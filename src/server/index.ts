import type { ServerWebSocket } from 'bun';
import { randomBytes } from 'node:crypto';
import { extname, resolve, sep } from 'node:path';
import { maps, weapons } from '../shared/catalog';
import { decodeInput, encodeSnapshot, type NetEntity, type NetEvent, type Snapshot } from '../shared/protocol';
import { getConfig, isMode, type GameMode, type ServerConfig } from './config';
import { PlayerStore, secureEqual, type Profile } from './store';
import { createMatch } from './simulation';
import { createAccessGate } from './site-access';

type PortalIdentity={id:string;name:string;kind:'guest'|'account'};
type SocketState={portal?:PortalIdentity;id?:number;opened:number;seen:number;inputAt:number;inputCount:number;
  controlAt:number;controlCount:number;bad:number;lastSeq:number;seqOffset:number;previous?:Snapshot};
type Socket=ServerWebSocket<SocketState>;
type Player={id:number;profile:Profile;socket?:Socket;room?:string;ready:boolean;team:number;spectating:boolean;expiresAt:number};
type Room={
  code:string;name:string;private:boolean;map:number;mode:GameMode;bots:number;teams:1|2|4;host:number;
  members:Set<number>;status:'lobby'|'playing'|'ended';sim?:ReturnType<typeof createMatch>;events:NetEvent[];
  latest?:Snapshot; lastScoreTick:number;
};
const control = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;
const safeText=(x:unknown,max:number):string=>typeof x==='string'?Array.from(x.normalize('NFKC').replace(control,'').trim()).slice(0,max).join(''):'';
const numeric = (v:unknown,min:number,max:number):v is number => typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max;
const ordinaryHeaders={'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{...ordinaryHeaders,'cache-control':'no-store'}});
const CANDIDATE_FILES=new Set(['.html','.js','.css','.png','.svg','.webp','.avif','.jpg','.jpeg','.ico','.woff2','.woff','.mp3','.ogg','.wav','.json','.map','.webmanifest','.wasm','.bin','.glb']);
function board(entities:NetEntity[]){return [...entities].sort((a,b)=>b.score-a.score||b.kills-a.kills||a.id-b.id).slice(0,128)
  .map(({id,name,score,kills,team,bot,phase})=>({id,name,score,kills,team,bot,alive:phase!=='dead'}));}

export function startServer(options:Partial<ServerConfig>={}) {
  const cfg=getConfig(options);
  const portalOrigin=Bun.env.PORTAL_ORIGIN;
  const portalToken=Bun.env.PORTAL_INTERNAL_TOKEN;
  if(!!portalOrigin!==!!portalToken)throw new Error('PORTAL_ORIGIN and PORTAL_INTERNAL_TOKEN must be configured together');
  if(portalOrigin){
    const u=new URL(portalOrigin);
    if(!['http:','https:'].includes(u.protocol)||!['127.0.0.1','[::1]','localhost'].includes(u.hostname)||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw new Error('PORTAL_ORIGIN must be a trusted loopback origin');
  }
  const portalFetch=(path:string,req:Request,internal=false)=>{
    const headers=new Headers();
    const cookie=req.headers.get('cookie');
    if(cookie)headers.set('cookie',cookie);
    if(internal)headers.set('authorization','Bearer '+portalToken);
    return fetch(new URL(path,portalOrigin!),{headers,redirect:'error',signal:AbortSignal.timeout(2500)});
  };
  async function portalIdentity(req:Request):Promise<PortalIdentity|undefined>{
    try{
      const answer=await portalFetch('/api/internal/identity',req,true);
      if(!answer.ok)return;
      const x=await answer.json() as Partial<PortalIdentity>;
      if(typeof x.id==='string'&&x.id.length>=1&&x.id.length<=200&&typeof x.name==='string'&&safeText(x.name,24)&&['account','guest'].includes(x.kind??''))return x as PortalIdentity;
    }catch{}
  }
  const gatePath=Bun.env.GRID_GAMES_ACCESS_DB;
  const portalPath=Bun.env.GRID_GAMES_PORTAL;
  if(!!gatePath!==!!portalPath) throw new Error('Games access database and portal must be configured together');
  const access=gatePath?createAccessGate(gatePath):null;
  const store=new PlayerStore(cfg.dbPath);
  const peers=new Map<number,Player>(), profiles=new Map<string,Player>(), rooms=new Map<string,Room>(), sockets=new Set<Socket>();
  const root=resolve(cfg.staticDir);
  const createdAt=Date.now();
  let nextId=1, stopping=false, latestTickMs=0, stepCount=0, snapshotPhase=0, snapshotPending=false;
  let loop:ReturnType<typeof setInterval>|undefined;

  function warn(e:unknown){if(cfg.logLevel!=='silent')console.warn('[neon]',e instanceof Error?e.message:String(e));}
  function safeSend(ws:Socket|undefined, value:Record<string,unknown>){if(ws?.readyState===1)ws.send(JSON.stringify(value));}
  function error(ws:Socket,message:string){safeSend(ws,{type:'error',message});}
  function members(r:Room){return [...r.members].map(id=>peers.get(id)).filter((p):p is Player=>!!p);}
  function summary(r:Room){return {code:r.code,name:r.name,private:r.private,map:r.map,mode:r.mode,bots:r.bots,teams:r.teams,
    host:r.host,status:r.status,players:members(r).filter(p=>!p.spectating&&p.socket).length,maxPlayers:cfg.maxPlayers};}
  function publicRooms(){return [...rooms.values()].filter(r=>!r.private&&r.status!=='ended').map(summary);}
  function lobby(r:Room){return {...summary(r),members:members(r).map(p=>({id:p.id,name:p.profile.name,
    ready:p.ready,team:p.team,spectating:p.spectating,connected:!!p.socket}))};}
  function cast(r:Room,m:Record<string,unknown>){for(const p of members(r))safeSend(p.socket,m);}
  function castLobby(r:Room){cast(r,{type:'lobby',room:lobby(r)});}
  function tellMatch(p:Player,r:Room){if(p.socket){
    p.socket.data.previous=undefined;p.socket.data.lastSeq=0;
    p.socket.data.seqOffset=r.sim?.entities.get(p.id)?.input.seq??0;
    safeSend(p.socket,{type:'match',map:r.map,mode:r.mode,bots:r.bots,teams:r.teams,tickRate:cfg.tickRate,spectating:p.spectating});
  }}
  function expire(p:Player){
    leave(p,false);
    peers.delete(p.id);profiles.delete(p.profile.id);
  }
  function leave(p:Player,notify=true){
    const r=p.room?rooms.get(p.room):undefined;
    p.room=undefined;p.ready=false;p.team=0;p.spectating=false;
    if(p.socket){p.socket.data.previous=undefined;p.socket.data.lastSeq=0;}
    if(r){
      r.members.delete(p.id);r.sim?.removePlayer(p.id);
      if(!r.members.size)rooms.delete(r.code);
      else {
        if(r.host===p.id)r.host=(members(r).find(v=>v.socket)?.id??members(r)[0]?.id)??0;
        castLobby(r);
      }
    }
    if(notify)safeSend(p.socket,{type:'left'});
  }
  function disconnected(ws:Socket){
    sockets.delete(ws);
    const p=ws.data.id===undefined?undefined:peers.get(ws.data.id);
    if(!p||p.socket!==ws)return;
    p.socket=undefined;p.expiresAt=Date.now()+cfg.reconnectSeconds*1000;
    const r=p.room?rooms.get(p.room):undefined;
    if(r){
      // Release held inputs without removing the entity, to allow a short authenticated resume.
      const e=r.sim?.entities.get(p.id);
      if(e&&e.input.seq<0xffffffff)r.sim?.input(p.id,{seq:e.input.seq+1,buttons:0,yaw:e.yaw,pitch:e.pitch,weapon:-1,build:-1});
      if(r.host===p.id)r.host=members(r).find(v=>v.socket)?.id??p.id;
      castLobby(r);
    }
  }
  function hello(ws:Socket,m:Record<string,unknown>){
    if(cfg.password&&(typeof m.password!=='string'||m.password.length>256||!secureEqual(m.password,cfg.password))){
      error(ws,'Serverpasswort fehlt oder ist falsch.');ws.close(1008,'Serverpasswort');return;
    }
    const resume=typeof m.resume==='string'&&/^[\w-]{43}$/.test(m.resume)?m.resume:undefined;
    const existing=resume?store.resume(resume):null;
    const name=safeText(m.name,24);
    if(!ws.data.portal&&!existing&&!name){error(ws,'Spielername fehlt.');return;}
    const portal=ws.data.portal;
    const issued=portal?{profile:store.portalProfile(portal.kind+':'+portal.id,safeText(portal.name,24)),token:null}:existing?{profile:existing,token:resume!}:store.create(name);
    let p=profiles.get(issued.profile.id);
    if(!p){
      // Positive human IDs stay separate from the simulation's non-player ID range.
      if(nextId>=0x10000)nextId=1;
      while(peers.has(nextId)){nextId++;if(nextId>=0x10000)nextId=1;}
      p={id:nextId++,profile:issued.profile,ready:false,team:0,spectating:false,expiresAt:Infinity};
      peers.set(p.id,p);profiles.set(p.profile.id,p);
    }
    const old=p.socket;
    p.socket=ws;p.expiresAt=Infinity;ws.data.id=p.id;
    if(old&&old!==ws)old.close(1008,'Sitzung übernommen');
    safeSend(ws,{type:'welcome',id:p.id,token:issued.token,portalProfile:!!portal,profile:p.profile,tickRate:cfg.tickRate,snapshotRate:cfg.snapshotRate});
    const r=p.room?rooms.get(p.room):undefined;
    if(r){
      castLobby(r);
      if(r.status==='playing') tellMatch(p,r);
      else if(r.status==='ended'&&r.latest) safeSend(ws,{type:'result',winner:r.latest.winner,scores:board(r.latest.entities)});
    }
  }
  function settings(m:Record<string,unknown>,r?:Room):Pick<Room,"map"|"mode"|"bots"|"teams"> {
    const mode=m.mode===undefined?(r?.mode??cfg.modes[0]??'timed'):m.mode;
    if(!isMode(mode)||!cfg.modes.includes(mode))throw new Error('Unbekannter oder deaktivierter Modus.');
    const compatible=cfg.mapRotation.filter(i=>!!maps[i]?.royale===(mode==='royale'));
    if(!compatible.length)throw new Error('Für diesen Modus ist keine Karte konfiguriert.');
    const defaultMap=r&&compatible.includes(r.map)?r.map:(compatible[0]??0);
    const map=m.map===undefined?defaultMap:m.map;
    if(!numeric(map,0,maps.length-1)||!compatible.includes(map))throw new Error('Diese Karte ist im gewählten Modus nicht verfügbar.');
    // Old clients may still send a bot count. Public matches never spawn bots.
    const bots=0;
    const teams=m.teams===undefined?r?.teams??1:m.teams;
    if(teams!==1&&teams!==2&&teams!==4)throw new Error('Ungültige Teamgröße.');
    return {map,mode,bots,teams};
  }
  function joinRoom(p:Player,r:Room){
    if(p.room===r.code){safeSend(p.socket,{type:'lobby',room:lobby(r)});return;}
    if(r.members.size>=cfg.maxPlayers+16)throw new Error('Lobby ist voll.');
    leave(p,false);p.room=r.code;r.members.add(p.id);
    p.spectating=r.status!=='lobby'||members(r).filter(q=>!q.spectating).length>cfg.maxPlayers;
    castLobby(r);
    if(r.status==='playing')tellMatch(p,r);
    else if(r.status==='ended'&&r.latest)safeSend(p.socket,{type:'result',winner:r.latest.winner,scores:board(r.latest.entities)});
  }
  function nextTeam(r:Room,m:Player[]){
    const cap=cfg.maxPlayers;
    const maxTeams=Math.max(1,Math.ceil(cap/r.teams));
    const sizes=new Map<number,number>();
    for(const p of m){
      if(r.teams===1){p.team=0;continue;}
      let t=p.team;
      if(!numeric(t,1,maxTeams)||(sizes.get(t)??0)>=r.teams){
        t=1;while(t<maxTeams&&(sizes.get(t)??0)>=r.teams)t++;
      }
      p.team=t;sizes.set(t,(sizes.get(t)??0)+1);
    }
  }
  function startMatch(r:Room){
    if(r.status==='playing')throw new Error('Match läuft bereits.');
    const playing=members(r).filter(m=>m.socket&&!m.spectating);
    if(!playing.length||playing.some(m=>!m.ready))throw new Error('Alle Mitspieler müssen bereit sein.');
    const active=[...rooms.values()].filter(room=>room.status==='playing');
    if(active.length>=12)throw new Error('Zu viele laufende Matches; bitte später erneut versuchen.');
    nextTeam(r,playing);
    if((r.mode==='royale'||r.mode==='elimination')&&new Set(playing.map(p=>p.team?'T'+p.team:'P'+p.id)).size<2)throw new Error('Mindestens zwei gegnerische Spieler oder Teams müssen bereit sein.');
    const simulation=createMatch({map:r.map,mode:r.mode,bots:0,humansOnly:true,maxPlayers:cfg.maxPlayers,teams:r.teams,tickRate:cfg.tickRate});
    for(const m of playing)simulation.addPlayer(m.id,m.profile.name,m.team);
    r.sim=simulation;r.status='playing';r.latest=undefined;r.events=[];r.lastScoreTick=0;
    castLobby(r);
    for(const m of members(r))tellMatch(m,r);
  }
  function onControl(ws:Socket,m:Record<string,unknown>){
    if(typeof m.type!=='string')throw new Error('Nachrichtentyp fehlt.');
    if(ws.data.id===undefined){if(m.type!=='hello')throw new Error('Zuerst anmelden.');hello(ws,m);return;}
    const p=peers.get(ws.data.id);
    if(!p||p.socket!==ws)return;
    switch(m.type){
      case 'ping':
        if(typeof m.sent==='number'&&Number.isFinite(m.sent))safeSend(ws,{type:'pong',sent:m.sent});
        return;
      case 'list':safeSend(ws,{type:'rooms',rooms:publicRooms()});return;
      case 'portalJoin': {
        const code=safeText(m.code,10).toUpperCase();
        if(!ws.data.portal){safeSend(ws,{type:'portalJoinResult',code,ok:false,message:'Portal-Anmeldung fehlt.'});return;}
        const r=rooms.get(code);
        if(!r||r.private||r.status!=='lobby'||!peers.get(r.host)?.socket|| (p.room!==r.code && members(r).filter(q=>!q.spectating).length>=cfg.maxPlayers)){
          safeSend(ws,{type:'portalJoinResult',code,ok:false,message:'Die Lobby ist privat, nicht mehr verfügbar oder voll.'});return;
        }
        try{joinRoom(p,r);safeSend(ws,{type:'portalJoinResult',code,ok:p.room===r.code&&!p.spectating});}
        catch{safeSend(ws,{type:'portalJoinResult',code,ok:false,message:'Die Lobby konnte nicht betreten werden.'});}
        return;
      }
      case 'profile':{
        if(ws.data.portal)throw new Error('Ändere deinen Namen im Portal.');
        const name=safeText(m.name,24);if(!name)throw new Error('Spielername fehlt.');
        if(p.room)throw new Error('Verlasse die Lobby zum Ändern des Profils.');
        const updated=store.update(p.profile.id,name);if(updated)p.profile=updated;
        safeSend(ws,{type:'profile',profile:p.profile});return;
      }
      case 'create': {
        if(rooms.size>=128)throw new Error('Lobby-Limit erreicht.');
        const opts=settings(m);let code:string;
        do{code=randomBytes(4).toString('hex').toUpperCase();}while(rooms.has(code));
        const r:Room={...opts,code,name:safeText(m.name,40)||p.profile.name+' · Lobby',private:m.private===true,
          host:p.id,members:new Set(),status:'lobby',events:[],lastScoreTick:0};
        rooms.set(code,r);joinRoom(p,r);return;
      }
      case 'join':{
        const code=safeText(m.code,10).toUpperCase();
        const r=rooms.get(code);if(!r)throw new Error('Lobby nicht gefunden.');
        joinRoom(p,r);return;
      }
      case 'leave':leave(p);return;
    }
    const r=p.room?rooms.get(p.room):undefined;
    if(!r)throw new Error('Du bist nicht in einer Lobby.');
    switch(m.type){
      case 'ready':
        if(r.status==='playing'||p.spectating||typeof m.ready!=='boolean')throw new Error('Bereitstatus nicht verfügbar.');
        p.ready=m.ready;castLobby(r);return;
      case 'team':
        if(r.status==='playing'||p.spectating||!numeric(m.team,0,Math.ceil(cfg.maxPlayers/r.teams)))throw new Error('Team nicht verfügbar.');
        if(r.teams===1&&m.team!==0)throw new Error('Solomodus hat keine Teams.');
        if(m.team&&members(r).filter(v=>v!==p&&!v.spectating&&v.team===m.team).length>=r.teams)throw new Error('Dieses Team ist voll.');
        p.team=m.team;p.ready=false;castLobby(r);return;
      case 'spectate':
        if(typeof m.active!=='boolean'||(r.status==='playing'&&m.active===false))throw new Error('Zuschauerstatus kann nicht geändert werden.');
        if(!m.active&&p.spectating&&members(r).filter(v=>!v.spectating).length>=cfg.maxPlayers)throw new Error('Keine freien Spielerplätze.');
        p.spectating=m.active;p.ready=false;
        if(p.spectating&&r.status==='playing')r.sim?.removePlayer(p.id);
        safeSend(ws,{type:'spectate',active:p.spectating});castLobby(r);return;
      case 'configure': {
        if(r.host!==p.id||r.status==='playing')throw new Error('Nur der Host darf vor dem Match konfigurieren.');
        const next=settings(m,r);const teamChanged=r.teams!==next.teams;
        Object.assign(r,next);for(const q of members(r)){q.ready=false;if(teamChanged)q.team=0;}castLobby(r);return;
      }
      case 'start':
        if(r.host!==p.id)throw new Error('Nur der Host darf starten.');
        startMatch(r);return;
      case 'chat':{
        const body=safeText(m.text,160);if(!body)return;
        cast(r,{type:'chat',id:p.id,name:p.profile.name,text:body,at:Date.now()});return;
      }
      case 'resync':ws.data.previous=undefined;return;
      default:throw new Error('Unbekannter Nachrichtentyp.');
    }
  }

  function allow(ws:Socket,binary:boolean,now:number) {
    const d=ws.data;
    if(binary){if(now-d.inputAt>=1000){d.inputAt=now;d.inputCount=0;}return ++d.inputCount<=Math.max(120,cfg.tickRate*4);}
    if(now-d.controlAt>=1000){d.controlAt=now;d.controlCount=0;}return ++d.controlCount<=(d.id===undefined?5:18);
  }
  function malformed(ws:Socket){if(++ws.data.bad>=5)ws.close(1008,'Ungültige Pakete');else error(ws,'Ungültiges Netzwerkpaket.');}
  function receive(ws:Socket,data:string|Buffer){
    const now=Date.now();const binary=typeof data!=='string';
    if(!allow(ws,binary,now)){if(++ws.data.bad>=5)ws.close(1008,'Rate limit');return;}
    if(typeof data==='string'){
      if(data.length>1000){malformed(ws);return;}
      let m:unknown;
      try{m=JSON.parse(data);}catch{malformed(ws);return;}
      if(!m||typeof m!=='object'||Array.isArray(m)){malformed(ws);return;}
      ws.data.seen=now;
      try{onControl(ws,m as Record<string,unknown>);}catch(e){if(e instanceof Error)error(ws,e.message);else error(ws,'Aktion fehlgeschlagen.');}
      return;
    }
    const frame=decodeInput(data);
    if(!frame||frame.weapon>=weapons.length){malformed(ws);return;}
    if(ws.data.id===undefined){malformed(ws);return;}
    const p=peers.get(ws.data.id),room=p?.room?rooms.get(p.room):undefined;
    if(!p||p.socket!==ws||p.spectating||!room?.sim||room.status!=='playing')return;
    if(frame.seq<=ws.data.lastSeq||frame.seq-ws.data.lastSeq>4096)return;
    if(frame.seq+ws.data.seqOffset>0xffffffff)return;
    ws.data.lastSeq=frame.seq;ws.data.seen=now;room.sim.input(p.id,{...frame,seq:frame.seq+ws.data.seqOffset});
  }
  function interest(s:Snapshot,p:Player):Snapshot {
    const self=s.entities.find(e=>e.id===p.id);
    const aim=self&&self.phase!=='dead'?self:s.entities.find(e=>e.phase!=='dead'&&!e.bot&&(!self?.team||e.team===self.team))??s.entities.find(e=>e.phase!=='dead')??self;
    if(!aim||s.entities.length<30)return s;
    const radius=1600, distance=(o:{x:number;z:number})=>(o.x-aim.x)**2+(o.z-aim.z)**2<=radius**2;
    const entities=s.entities.filter(e=>e===self||(!e.bot&&e.team!==0&&e.team===aim.team)||distance(e));
    const visible=new Set(entities.map(e=>e.id));
    return {...s,entities,builds:s.builds.filter(distance),loot:s.loot.filter(distance),
      events:s.events.filter(e=>e.type==='kill'||e.type==='match'||visible.has(e.actor)||e.target===p.id)};
  }
  function broadcastSnapshots(r:Room, simulation:NonNullable<Room['sim']>, nowTick:number, first:Snapshot){
    const events=r.events;r.events=[];
    // Reuse public entities, loot and builds for every recipient; only own state differs.
    const entityOffsets=new Map(first.entities.map((entity,index)=>[entity.id,index]));
    for(const p of members(r)){
      const ws=p.socket;if(!ws||ws.readyState!==1)continue;
      const own=simulation.entities.get(p.id), index=entityOffsets.get(p.id);
      let entities=first.entities;
      if(own&&index!==undefined){entities=entities.slice();entities[index]={...entities[index]!,vy:own.vy,reload:own.reload,unlocked:own.unlocked.slice(),unlockedMask:own.unlockedMask};}
      const shot=interest({...first,entities,ack:Math.max(0,(own?.ack??0)-ws.data.seqOffset),events},p);
      const old=ws.data.previous;
      const baseline=old&&shot.tick>old.tick&&shot.tick%Math.max(1,Math.round(cfg.tickRate*2))>=Math.ceil(cfg.tickRate/cfg.snapshotRate)?old:undefined;
      const sent=ws.send(encodeSnapshot(shot,baseline));
      if(sent!==0)ws.data.previous=shot;
    }
    if(nowTick-r.lastScoreTick>=cfg.tickRate){
      r.lastScoreTick=nowTick;cast(r,{type:'scoreboard',scores:board(first.entities)});
    }
  }
  function finish(r:Room,s:Snapshot){
    r.status='ended';r.latest=s;
    const winning=s.entities.find(e=>e.id===s.winner);
    const entries=new Map(s.entities.map(e=>[e.id,e]));
    store.record(members(r).flatMap(p=> {
      const row=entries.get(p.id);
      return row?[{id:p.profile.id,won:s.winner===p.id||!!winning?.team&&winning.team===row.team,kills:row.kills,score:row.score}]:[];
    }));
    for(const p of members(r)){p.ready=false;p.profile=store.profile(p.profile.id)??p.profile;}
    cast(r,{type:'result',winner:s.winner,scores:board(s.entities)});castLobby(r);
  }
  function advance(lastInBatch:boolean){
    const t=performance.now();stepCount++;snapshotPhase+=cfg.snapshotRate;
    if(snapshotPhase>=cfg.tickRate){snapshotPhase-=cfg.tickRate;snapshotPending=true;}
    // During timer catch-up, keep every simulation tick but send only the latest state.
    const sendFrame=lastInBatch&&snapshotPending;if(sendFrame)snapshotPending=false;
    for(const r of rooms.values()){
      const sim=r.sim;
      if(r.status!=='playing'||!sim)continue;
      try{
        sim.step(1/cfg.tickRate);
        r.events.push(...sim.events.slice(0,Math.max(0,1024-r.events.length)));
        if(sim.ended||sendFrame){
          const first=sim.snapshot();
          broadcastSnapshots(r,sim,first.tick,first);
          if(sim.ended)finish(r,first);
        }
      }catch(e){warn(e);r.status='lobby';r.sim=undefined;r.events=[];cast(r,{type:'error',message:'Das Match wurde wegen eines Serverfehlers abgebrochen.'});castLobby(r);}
    }
    if(stepCount%cfg.tickRate===0){
      const now=Date.now();
      for(const ws of sockets)if((ws.data.id===undefined&&now-ws.data.opened>10_000)||now-ws.data.seen>60_000)ws.close(1008,'Zeitüberschreitung');
      for(const p of peers.values())if(!p.socket&&now>p.expiresAt)expire(p);
    }
    latestTickMs=performance.now()-t;
  }
  function originAllowed(req:Request,url:URL){
    const origin=req.headers.get('origin');if(!origin)return true;
    if(cfg.allowedOrigins.includes(origin))return true;
    try{const o=new URL(origin);return (o.protocol==='http:'||o.protocol==='https:')&&o.host===url.host;}catch{return false;}
  }
  async function serveStatic(req:Request,url:URL):Promise<Response>{
    if(req.method!=='GET'&&req.method!=='HEAD')return json({error:'Methode nicht erlaubt'},405);
    let path:string;try{path=decodeURIComponent(url.pathname);}catch{return json({error:'Ungültiger Pfad'},400);}
    if(path.includes('\\')||path.includes('\u0000')||path.split('/').some(s=>s==='..'||s.startsWith('.')))return json({error:'Ungültiger Pfad'},400);
    const ext=extname(path).toLowerCase();
    if(ext&&!CANDIDATE_FILES.has(ext))return json({error:'Nicht gefunden'},404);
    const candidate=resolve(root,'.'+path);
    if(candidate!==root&&!candidate.startsWith(root+sep))return json({error:'Ungültiger Pfad'},400);
    const file=Bun.file(ext?candidate:resolve(root,'index.html'));
    if(!await file.exists())return json({error:ext?'Datei nicht gefunden':'Client fehlt. Zuerst bun run build ausführen.'},ext?404:503);
    const headers=new Headers({...ordinaryHeaders,'Content-Type':file.type,
      'Cache-Control':ext&&ext!=='.html'&&/[-.][a-z0-9]{8,}\./i.test(path)?'public,max-age=31536000,immutable':'no-cache'});
    if(portalOrigin&&req.method==='GET'&&(!ext||ext==='.html')){
      headers.set('Cache-Control','private, no-store');
      try{
        const session=await portalFetch('/api/auth/session',req);
        if(session.ok)for(const value of session.headers.getSetCookie())headers.append('Set-Cookie',value);
      }catch{}
    }
    return new Response(req.method==='HEAD'?null:file,{headers});
  }
  const server=Bun.serve<SocketState>({
    hostname:cfg.hostname,port:cfg.port,
    async fetch(req,server){
      const url=new URL(req.url),path=url.pathname;
      if(access&&path!=='/health'){
        const blocked=await access.check(req,url);
        if(blocked)return blocked;
        if(path==='/__grid_auth')return new Response(null,{status:204,headers:{'Cache-Control':'private, no-store'}});
        if(path==='/'&&(req.method==='GET'||req.method==='HEAD')){
          return new Response(req.method==='HEAD'?null:Bun.file(portalPath!),{headers:{...ordinaryHeaders,'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store'}});
        }
      }
      if(path==='/ws'){
        if(!originAllowed(req,url))return json({error:'WebSocket-Origin nicht erlaubt'},403);
        if(stopping||sockets.size>=Math.max(64,cfg.maxPlayers*8))return json({error:'Server ausgelastet'},503);
        const now=Date.now();
        const portal=portalOrigin?await portalIdentity(req):undefined;
        if(portalOrigin&&!portal)return json({error:'Portal-Anmeldung fehlt oder ist abgelaufen.'},401);
        if(server.upgrade(req,{data:{portal,opened:now,seen:now,inputAt:now,inputCount:0,controlAt:now,controlCount:0,bad:0,lastSeq:0,seqOffset:0}}))return;
        return json({error:'WebSocket-Upgrade erforderlich'},426);
      }
      if(path.startsWith('/api/admin/')){
        const bearer=req.headers.get('authorization')??'';
        if(!cfg.adminToken||bearer.length>512||!secureEqual(bearer,'Bearer '+cfg.adminToken))return json({error:'Nicht autorisiert'},401);
        const kick=path.match(/^\/api\/admin\/kick\/(\d{1,8})$/);
        if(req.method==='POST'&&kick){
          const p=peers.get(Number(kick[1]));
          if(!p)return json({error:'Spieler nicht gefunden'},404);
          const ws=p.socket;expire(p);ws?.close(1008,'Entfernt');return json({ok:true});
        }
        return json({error:'Nicht gefunden'},404);
      }
      if(path==='/health'||path.startsWith('/api/')){
        if(req.method!=='GET')return json({error:'Methode nicht erlaubt'},405);
        if(path==='/health')return json({ok:true});
        if(path==='/api/portal/identity'){
          if(!portalOrigin)return json({enabled:false});
          const identity=await portalIdentity(req);
          if(!identity)return json({enabled:true,error:'Portal-Anmeldung nicht verfügbar.'},401);
          return json({enabled:true,account:{name:safeText(identity.name,24),kind:identity.kind},passwordRequired:!!cfg.password});
        }
        if(path==='/api/server')return json({name:cfg.name,tickRate:cfg.tickRate,snapshotRate:cfg.snapshotRate,maxPlayers:cfg.maxPlayers,
          passwordRequired:!!cfg.password,rooms:rooms.size,modes:cfg.modes,mapRotation:cfg.mapRotation,
          tickMs:latestTickMs,uptimeSeconds:Math.floor((Date.now()-createdAt)/1000)});
        if(path==='/api/rooms')return json({rooms:publicRooms()});
        if(path==='/api/profiles'||path==='/api/leaderboard')return json({profiles:store.leaderboard()});
        const profileId=path.match(/^\/api\/profiles\/([0-9a-f-]{36})$/i)?.[1];
        if(profileId){const profile=store.profile(profileId);return profile?json({profile}):json({error:'Profil nicht gefunden'},404);}
        return json({error:'Nicht gefunden'},404);
      }
      return serveStatic(req,url);
    },
    websocket:{
      idleTimeout:60,sendPings:true,maxPayloadLength:2048,backpressureLimit:1_048_576,closeOnBackpressureLimit:true,
      open(ws){sockets.add(ws);}, message:receive, close:disconnected,
      error(e,ws){warn(e);ws.close(1011,'Serverfehler');}
    }
  });
  const stepMs=1000/cfg.tickRate;let nextStep=performance.now()+stepMs;
  loop=setInterval(()=>{
    const now=performance.now();
    const due=now<nextStep?0:Math.min(4,1+Math.floor((now-nextStep)/stepMs));
    for(let i=0;i<due;i++){advance(i===due-1);nextStep+=stepMs;}
    if(now-nextStep>stepMs*4)nextStep=now+stepMs;
  },Math.max(4,Math.floor(stepMs/2)));
  async function stop(){
    if(stopping)return;stopping=true;
    if(loop)clearInterval(loop);
    for(const ws of sockets)ws.close(1001,'Server wird beendet');
    await server.stop(true);store.close();access?.close();
  }
  return {server,stop,config:cfg};
}

if(import.meta.main){
  const app=startServer();
  if(app.config.logLevel==='info')console.log(`[neon] ${app.config.name} · http://${app.config.hostname}:${app.server.port}`);
  const shutdown=()=>{void app.stop().catch(e=>{console.error(e);process.exitCode=1;});};
  process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown);
}
