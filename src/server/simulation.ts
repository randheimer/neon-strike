import { findArenaSpawn } from '../shared/arena-revision';
import { maps, weapons, terrain, mapGeometry, towns } from '../shared/catalog';
import { characterHit, onlineActorHeight } from '../shared/character-hitbox';
import { Buttons, type InputFrame, type NetEntity, type NetBuild, type NetLoot, type NetEvent, type Snapshot } from '../shared/protocol';

export interface MatchSettings { map: number; mode: string; bots: number; humansOnly?: boolean; maxPlayers: number; teams?: 1|2|4; tickRate: number; seed?: number; difficulty?: number; headshotMultiplier?: number }
const EYE=1.42, HEIGHT=1.48, RADIUS=.20, STEP=.27, GRID=3, WALL=.16;
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
const finite=(v:number,f=0)=>Number.isFinite(v)?v:f;
type Vector=[number,number,number];
type Phase=NetEntity['phase'];
type Kind=1|2|3|4|5;
type SimEntity=NetEntity & {
  vy:number; reload:number; unlocked:number[]; unlockedMask:number;
  ammo:number[]; supplies:number[]; rarities:number[]; input:InputFrame; pending:number; lastInputTick:number; ack:number;
  cool:number; dash:number; dashTime:number; activeBuild:number; rotation:number; pickaxe:boolean;
  heal:number; rapid:number; insta:number; double:number; respawn:number; aimSpread:number;
  behavior:number; target:number; goalX:number; goalZ:number; jumpAt:number; botType:number;
  maxHp:number; generation:number; botSeed:number; lastArenaSpawn?:[number,number];
};
interface Solid { id:number; x:number; z:number; w:number; d:number; h:number; base:number; mat?:string; slope?:number; axis?:string; hp:number; build?:NetBuild; owner?:number; placed?:number }
interface Loot extends NetLoot { type?:'ammo'|'health'|'armor'|'rapid'|'insta'|'double'; expires?:number }
interface Trace { tick:number; players:Map<number,{x:number;y:number;z:number;yaw:number;phase:Phase;generation:number}> }
interface Projectile { actor:number; x:number; y:number; z:number; vx:number; vy:number; vz:number; gravity:number; range:number; distance:number; damage:number; falloff:number; head:number; area:number; back:number }
const emptyInput=():InputFrame=>({seq:0,buttons:0,yaw:0,pitch:0,weapon:-1,build:-1});
const arenaBot=[{name:'Scout',hp:60,speed:3.3,points:100},{name:'Heavy',hp:145,speed:2,points:250},{name:'Ranger',hp:80,speed:2.6,points:175},{name:'Runner',hp:42,speed:4.7,points:125},{name:'Sentinel',hp:110,speed:2.9,points:200},{name:'OMEGA',hp:7200,speed:1.55,points:2500},{name:'Omega Guard',hp:165,speed:3.5,points:200}];
const battleBus={start:-2440,end:2450,y:410,z:150,speed:185};
const lootKinds=['health','ammo','armor','rapid','insta','double'] as const;
const teamModes=new Set(['survival','elimination','timed','boss']);
function uprightRay(o:Vector,d:Vector,x:number,y:number,z:number,w:number,h:number,l:number,limit:number) {
  let lo=0, hi=limit; const c=[x,y,z],r=[w/2,h/2,l/2];
  for(let i=0;i<3;i++){const mn=c[i]-r[i],mx=c[i]+r[i];if(Math.abs(d[i])<1e-8){if(o[i]<mn||o[i]>mx)return Infinity;continue}
    const a=(mn-o[i])/d[i],b=(mx-o[i])/d[i];lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));if(lo>hi)return Infinity}
  return lo;
}
function direction(yaw:number,pitch:number):Vector {const c=Math.cos(pitch);return [Math.sin(yaw)*c,Math.sin(pitch),-Math.cos(yaw)*c]}
function sphere(x:number,z:number,s:Solid,r:number) {
  const dx=Math.max(0,Math.abs(s.x-x)-s.w*.5),dz=Math.max(0,Math.abs(s.z-z)-s.d*.5);
  return r>0?dx*dx+dz*dz<r*r:dx===0&&dz===0;
}
function top(s:Solid,x:number,z:number) {
  if(s.slope)return s.base+s.h*clamp(.5+(s.axis==='x'?(x-s.x)/s.w:(z-s.z)/s.d)*s.slope,0,1);
  if(s.build?.kind===5)return s.base+s.h*(1-clamp(Math.max(Math.abs(x-s.x)/(s.w/2),Math.abs(z-s.z)/(s.d/2)),0,1));
  return s.base+s.h;
}
function overlaps(a:Solid,b:Solid) {
  const x0=Math.max(a.x-a.w/2,b.x-b.w/2),x1=Math.min(a.x+a.w/2,b.x+b.w/2),z0=Math.max(a.z-a.d/2,b.z-b.d/2),z1=Math.min(a.z+a.d/2,b.z+b.d/2);
  if(x1-x0<=.015||z1-z0<=.015)return false;
  if(a.build&&b.build&&(a.build.kind===1||b.build.kind===1)&&Math.min(x1-x0,z1-z0)<=WALL/2+.02)return false;
  for(const x of [x0+.001,(x0+x1)/2,x1-.001])for(const z of [z0+.001,(z0+z1)/2,z1-.001])
    if(Math.min(top(a,x,z),top(b,x,z))-Math.max(a.base,b.base)>.025)return true;
  return false;
}
class Spatial<T> {
  readonly cells=new Map<string,Set<T>>();
  constructor(readonly cell:number){}
  private key(x:number,z:number){return x+','+z}
  add(v:T,minX:number,maxX:number,minZ:number,maxZ:number){
    for(let i=Math.floor(minX/this.cell);i<=Math.floor(maxX/this.cell);i++)for(let j=Math.floor(minZ/this.cell);j<=Math.floor(maxZ/this.cell);j++){
      const k=this.key(i,j),bucket=this.cells.get(k); if(bucket)bucket.add(v);else this.cells.set(k,new Set([v]));
    }
  }
  remove(v:T,minX:number,maxX:number,minZ:number,maxZ:number){
    for(let i=Math.floor(minX/this.cell);i<=Math.floor(maxX/this.cell);i++)for(let j=Math.floor(minZ/this.cell);j<=Math.floor(maxZ/this.cell);j++){
      const k=this.key(i,j),bucket=this.cells.get(k);if(bucket){bucket.delete(v);if(!bucket.size)this.cells.delete(k)}
    }
  }
  query(minX:number,maxX:number,minZ:number,maxZ:number) {
    const seen=new Set<T>();
    for(let i=Math.floor(minX/this.cell);i<=Math.floor(maxX/this.cell);i++)for(let j=Math.floor(minZ/this.cell);j<=Math.floor(maxZ/this.cell);j++){
      const q=this.cells.get(this.key(i,j));if(q)for(const e of q)seen.add(e)
    }
    return seen;
  }
}
export class Simulation {
  readonly entities=new Map<number,SimEntity>();
  readonly structures=new Map<number,Solid>();
  readonly caches=new Map<number,Loot>();
  readonly seenDestroyed=new Set<number>();
  readonly blocks=new Spatial<Solid>(12);
  readonly agents=new Spatial<SimEntity>(24);
  readonly settings:MatchSettings;
  readonly royale:boolean;
  readonly mapIndex:number;
  readonly half:number;
  events:NetEvent[]=[];
  tick=0; age=0; wave=1; ended=false; winner:number|undefined; zone={x:0,z:0,radius:2900};
  private seed:number;
  private desiredBots:number;
  private botSerial=0x10000;
  private structureSerial=10000;
  private lootSerial=0;
  private roundMax=180;
  private wavePause=0;
  private bossDelay=0;
  private timerTime=0;
  private bossKills=0;
  private guardStage=0;
  private currentBoss=0;
  private queue=0;
  private projectilePool:Projectile[]=[];
  private activeProjectiles:Projectile[]=[];
  private history:Trace[]=[];
  private arenaSpawnCandidates:[number,number][]=[];
  constructor(settings:MatchSettings) {
    this.settings={...settings,tickRate:clamp(finite(settings.tickRate,30),10,120)};
    this.mapIndex=maps[settings.map]?.royale||settings.mode==='royale'?maps.findIndex(m=>m.royale):clamp(Math.trunc(finite(settings.map)),0,maps.length-1);
    const map=maps[this.mapIndex]; this.royale=!!map.royale; this.half=map.size/2;
    this.seed=(settings.seed??(Date.now()^0x37a0ccd3))>>>0||1;
    this.desiredBots=settings.humansOnly?0:this.royale?clamp(Math.trunc(finite(settings.bots,99))+1,1,501):clamp(Math.trunc(finite(settings.bots,16)),0,500);
    this.bossDelay=settings.mode==='boss'?.15:24;
    const geo=mapGeometry(map,this.mapIndex);
    for(const [i,b] of geo.blocks.entries())this.addSolid({...b,id:i+1,hp:this.royale?(b.mat==='tree'?150:b.mat==='crate'?50:150):Infinity});
    for(const [i,b] of geo.ramps.entries())this.addSolid({...b,id:-1-i,hp:Infinity});
    for(const [i,b] of geo.extra.entries())this.addSolid({...b,id:-4000-i,hp:Infinity});
    if(this.royale)this.seedCaches();
    else if(this.settings.humansOnly){
      // A geometry-checked grid covers the whole arena, not just its default entry lane.
      const extent=this.half-3;
      for(let z=0;z<13;z++)for(let x=0;x<13;x++){
        const px=extent*(x/6-1),pz=extent*(z/6-1);
        if(!this.blocked(px,pz,0))this.arenaSpawnCandidates.push([px,pz]);
      }
    }
  }
  private random(){let x=this.seed;x^=x<<13;x^=x>>>17;x^=x<<5;this.seed=x>>>0;return this.seed/4294967296}
  private range(lo:number,hi:number){return lo+(hi-lo)*this.random()}
  private base(x:number,z:number){return this.royale?terrain(x,z):0}
  private addSolid(s:Solid){this.structures.set(s.id,s);this.blocks.add(s,s.x-s.w/2,s.x+s.w/2,s.z-s.d/2,s.z+s.d/2)}
  private deleteSolid(s:Solid){this.structures.delete(s.id);this.blocks.remove(s,s.x-s.w/2,s.x+s.w/2,s.z-s.d/2,s.z+s.d/2);if(!s.build&&s.id>0)this.seenDestroyed.add(s.id)}
  private near(x:number,z:number,r=.3){return this.blocks.query(x-r,x+r,z-r,z+r)}
  private floor(x:number,z:number,feet:number,step=STEP){
    let h=this.base(x,z);
    for(const b of this.near(x,z))if(sphere(x,z,b,RADIUS*.65)){
      const q=top(b,x,z);if(q<=feet+step+.02&&q>=h)h=q;
    }
    return h;
  }
  private blocked(x:number,z:number,feet:number,height=HEIGHT,radius=RADIUS) {
    if(Math.abs(x)>this.half-.57-radius||Math.abs(z)>this.half-.57-radius)return true;
    for(const b of this.near(x,z,radius))if(sphere(x,z,b,radius)&&b.base<feet+height-.015&&top(b,x,z)>feet+.035){
      if(b.build?.kind===1&&b.build.edit===2&&Math.abs(b.w>b.d?x-b.x:z-b.z)<.58-radius&&feet>=b.base-.08&&feet+height<=b.base+2.35)continue;
      return true
    }
    return false;
  }
  private spawnPoint(seed:number,bot:boolean):[number,number]{
    const original=maps[this.mapIndex].spawn;
    // Keep arena waves away from the human entry lane when free ground allows.
    const anchor:[number,number]=bot?[original[0],-original[1]]:original;
    const living=[...this.entities.values()].filter(e=>e.phase!=='dead');
    const clear=(x:number,z:number)=>!this.blocked(x,z,this.base(x,z));
    const gap=(x:number,z:number,min:number,cross:number)=>living.every(e=>{
      const dx=e.x-x,dz=e.z-z,dist=e.bot===bot?min:cross;
      return dx*dx+dz*dz>dist*dist;
    });
    return findArenaSpawn(anchor,this.half,(x,z)=>clear(x,z)&&gap(x,z,1.8,8),seed)
      ?? findArenaSpawn(anchor,this.half,(x,z)=>clear(x,z)&&gap(x,z,1,1),seed)
      ?? findArenaSpawn(anchor,this.half,clear) ?? original;
  }
  private onlineArenaSpawn(e:SimEntity):[number,number]|undefined {
    const living=[...this.entities.values()].filter(p=>p.id!==e.id&&p.phase==='ground');
    const previous=e.lastArenaSpawn;
    const minGap=2*RADIUS+.05;
    const distance=(x:number,z:number,px:number,pz:number)=>(x-px)**2+(z-pz)**2;
    const alternate=(x:number,z:number)=>!previous||distance(x,z,previous[0],previous[1])>=16;
    const available=(x:number,z:number)=>!this.blocked(x,z,0)&&
      living.every(p=>distance(x,z,p.x,p.z)>minGap**2);
    const candidates=this.arenaSpawnCandidates.flatMap(point=>{
      const [x,z]=point;
      if(!available(x,z))return [];
      let nearest=Infinity,enemy=Infinity;
      for(const p of living){
        const d=distance(x,z,p.x,p.z);
        nearest=Math.min(nearest,d);
        if(this.hostile(e,p))enemy=Math.min(enemy,d);
      }
      return [{point,score:Number.isFinite(enemy)?enemy:nearest}];
    });
    if(candidates.length){
      const varied=candidates.filter(({point:[x,z]})=>alternate(x,z));
      const pool=varied.length?varied:candidates;
      if(!living.length)return pool[Math.floor(this.random()*pool.length)].point;
      pool.sort((a,b)=>b.score-a.score);
      // Randomize among strong candidates instead of repeatedly using the single farthest corner.
      const best=pool[0].score;
      const shortlist=pool.slice(0,8).filter(p=>p.score>=best*.7);
      return shortlist[Math.floor(this.random()*shortlist.length)].point;
    }
    const anchor=maps[this.mapIndex].spawn;
    return findArenaSpawn(anchor,this.half,(x,z)=>available(x,z)&&alternate(x,z))
      ?? findArenaSpawn(anchor,this.half,available);
  }
  private resetPlayer(e:SimEntity,id:number) {
    const onlineArena=!this.royale&&this.settings.humansOnly&&!e.bot;
    const point=this.royale?[0,0]:onlineArena?this.onlineArenaSpawn(e):this.spawnPoint(id%13,e.bot);
    // If even the denser fallback has no room, wait rather than overlap a player or wall.
    if(!point){e.phase='dead';e.hp=0;e.respawn=.25;return}
    const [x,z]=point;
    if(onlineArena)e.lastArenaSpawn=[x,z];
    e.x=x;e.z=z;e.y=this.base(x,z)+EYE;e.vy=0;e.phase=this.royale?'bus':'ground';e.generation++;
    if(this.royale){e.x=this.busX;e.z=battleBus.z;e.y=battleBus.y+EYE;e.pitch=-.31}
    e.hp=e.maxHp;e.armor=this.royale?25:e.bot?0:50;e.cool=0;e.reload=0;e.dash=0;e.dashTime=0;e.respawn=0;e.aimSpread=0;e.pickaxe=false;e.activeBuild=0;e.rotation=0;e.pending=0;
    e.weapon=this.royale?4:this.settings.mode==='gun'?clamp(Math.floor(e.kills/4),0,weapons.length-1):0;
    e.ammo=weapons.map((w,i)=>!this.royale||i===4?w.max:0);
    e.supplies=weapons.map((w,i)=>!this.royale||i===4?w.max*3:0);
    e.rarities=weapons.map(()=>0);
    e.unlocked=this.royale?[4]:weapons.map((_,i)=>i);
    e.unlockedMask=e.unlocked.reduce((a,b)=>a|(1<<b),0)>>>0;
    e.mag=e.ammo[e.weapon];e.reserve=e.supplies[e.weapon];
    e.heal=0;e.insta=e.rapid=e.double=0;
  }
  private makeEntity(id:number,name:string,team:number,bot:boolean,type=0):SimEntity {
    const e:SimEntity={id,name,team,bot,x:0,y:EYE,z:0,yaw:0,pitch:0,phase:'ground',hp:100,armor:0,weapon:0,mag:0,reserve:0,score:0,kills:0,
      vy:0,reload:0,unlocked:[],unlockedMask:0,ammo:[],supplies:[],rarities:[],input:emptyInput(),pending:0,lastInputTick:this.tick,ack:0,
      cool:0,dash:0,dashTime:0,activeBuild:0,rotation:0,pickaxe:false,heal:0,rapid:0,insta:0,double:0,respawn:0,aimSpread:0,
      behavior:0,target:0,goalX:0,goalZ:0,jumpAt:this.range(1,24.5),botType:type,maxHp:bot?(this.royale?100:arenaBot[type].hp):100,generation:0,botSeed:this.random()};
    this.resetPlayer(e,id);
    this.entities.set(id,e);return e;
  }
  addPlayer(id:number,name:string,team?:number) {
    if(!Number.isInteger(id)||id<1||id>=0x10000||this.entities.has(id))return this.entities.get(id);
    const squad=this.settings.teams??1;
    const assigned=team!==undefined&&team>=0&&team<255?Math.trunc(team):squad>1?this.openTeam(squad):0;
    if(this.royale&&!this.settings.humansOnly&&this.entities.size>=this.desiredBots){
      const bots=[...this.entities.values()].reverse().filter(e=>e.bot);
      const b=bots.find(e=>e.team===assigned)??bots[0];if(b)this.entities.delete(b.id);
    }
    const e=this.makeEntity(id,name.slice(0,32),assigned,false);
    if(this.royale&&this.age>=this.busTravel){e.phase='dead';e.hp=0}
    return e;
  }
  removePlayer(id:number) {const e=this.entities.get(id);if(e&&!e.bot)this.entities.delete(id)}
  input(id:number,f:InputFrame) {
    const e=this.entities.get(id);
    if(!e||e.bot||this.ended||e.phase==='dead'||!Number.isInteger(f.seq)||f.seq<=e.input.seq||f.seq>0xffffffff)return false;
    if(!Number.isFinite(f.yaw)||!Number.isFinite(f.pitch)||!Number.isInteger(f.buttons))return false;
    const allowed=(1<<15)-1;
    if(f.buttons<0||f.buttons>allowed)return false;
    const frame:InputFrame={seq:f.seq,buttons:f.buttons&allowed,yaw:Math.atan2(Math.sin(f.yaw),Math.cos(f.yaw)),pitch:clamp(f.pitch,-1.35,1.35),
      weapon:Number.isInteger(f.weapon)&&f.weapon>=0&&f.weapon<weapons.length?f.weapon:-1,
      build:Number.isInteger(f.build)&&f.build>=0&&f.build<=5?f.build:-1,
      tick:f.tick!==undefined&&Number.isInteger(f.tick)?clamp(f.tick,this.tick-Math.ceil(this.settings.tickRate*.15),this.tick):this.tick};
    e.pending|=frame.buttons&~e.input.buttons;
    if(frame.weapon===-1)e.input.weapon>=0&&(frame.weapon=e.input.weapon);
    if(frame.build===-1)e.input.build>=0&&(frame.build=e.input.build);
    e.input=frame;e.lastInputTick=this.tick;
    return true;
  }
  private get busTravel(){return (battleBus.end-battleBus.start)/battleBus.speed}
  private get busX(){return Math.min(battleBus.end,battleBus.start+this.age*battleBus.speed)}
  private seedCaches() {
    for(const [x,z] of towns)for(let i=0;i<14;i++){const a=x+this.range(-75,75),b=z+this.range(-75,75),h=this.base(a,b);
      if(!this.blocked(a,b,h)){
        const roll=this.random();
        if(roll<.12)this.drop(a,h,b,-1,'health',1,null);
        else if(roll<.22)this.drop(a,h,b,-1,'armor',1,null);
        else this.drop(a,h,b,Math.floor(this.random()*weapons.length));
      }
    }
  }
  private drop(x:number,y:number,z:number,weapon:number,type?:Loot['type'],rarity?:number, lifetime:number|null=55) {
    const id=++this.lootSerial;
    this.caches.set(id,{id,x,y,z,weapon,rarity:rarity??Math.min(4,Math.floor(this.random()**2*5)),used:false,type,expires:type&&lifetime!==null?this.age+lifetime:undefined});
  }
  private openTeam(size:number){
    const occupancy=new Uint16Array(255);
    for(const e of this.entities.values())if(e.team>0&&e.team<255)occupancy[e.team]++;
    for(let i=1;i<255;i++)if(occupancy[i]&&occupancy[i]<size)return i;
    for(let i=1;i<255;i++)if(!occupancy[i])return i;
    return 0;
  }
  private spawnBot(type?:number) {
    const id=this.botSerial++;
    const t=type??Math.floor(this.random()*5);
    const count=[...this.entities.values()].filter(e=>e.bot).length;
    const squad=this.settings.teams??1;
    const team=this.royale?squad>1?this.openTeam(squad):0:teamModes.has(this.settings.mode)?250:0;
    const e=this.makeEntity(id,t>4?arenaBot[t].name:arenaBot[t].name+' '+(count+1),team,true,t);
    if(this.royale){
      const [x,z]=towns[count%towns.length];
      e.goalX=x+this.range(-75,75);e.goalZ=z+this.range(-75,75);
      if(this.age>=this.busTravel){e.phase='ground';e.x=e.goalX;e.z=e.goalZ;e.y=this.floor(e.x,e.z,600,0)+EYE}
    }else{
      const weapon=t===5?13:t===6?1:([1,0,3,4,10][t]??0);
      if(weapons[weapon])e.weapon=weapon;
    }
    return e;
  }
  private prepareBots(dt:number) {
    if(this.settings.humansOnly)return;
    if(this.royale){
      if(this.age<=dt+.0001)while(this.entities.size<this.desiredBots)this.spawnBot();
      return;
    }
    const mode=this.settings.mode,bots=[...this.entities.values()].filter(e=>e.bot&&e.phase!=='dead');
    const alive=bots.filter(e=>e.botType<5).length;
    for(const e of this.entities.values())if(e.bot&&e.phase==='dead')this.entities.delete(e.id);
    if(this.age<=dt+.0001)this.queue=mode==='boss'?Math.min(this.desiredBots,6):this.desiredBots;
    if(!alive&&!this.queue&&mode==='survival'){
      this.wavePause+=dt;
      if(this.wavePause>=2){this.wave++;this.wavePause=0;this.queue=this.desiredBots+Math.min(18,(this.wave-1)*3);
        for(const e of this.entities.values())if(!e.bot&&e.phase==='ground')e.hp=Math.min(100,e.hp+18);
      }
    }
    if(this.queue>0){const count=Math.min(this.queue,Math.max(0,this.desiredBots+Math.min(8,this.wave-1)-alive));for(let i=0;i<count;i++)this.spawnBot();this.queue-=count}
    if((mode==='gun'||mode==='timed'||mode==='deathmatch')&&alive<this.desiredBots&&this.age>dt+.01){
      this.timerTime-=dt;if(this.timerTime<=0){this.spawnBot();this.timerTime=.55}
    }
    if(mode==='boss'||mode==='survival'){
      const boss=bots.find(e=>e.botType===5);
      if(!boss){this.bossDelay-=dt;if(this.bossDelay<=0&&this.desiredBots>0){this.spawnBot(5);this.bossDelay=mode==='boss'?6:40}}
      else {
        const stage=boss.hp<=boss.maxHp*.32?2:boss.hp<=boss.maxHp*.66?1:0;
        if(this.currentBoss!==boss.id){this.currentBoss=boss.id;this.guardStage=0}
        if(stage>this.guardStage){
          this.guardStage=stage;
          for(let i=0;i<stage+1;i++){
            const guard=this.spawnBot(6);
            for(let attempt=0;attempt<14;attempt++){
              const dir=this.range(0,Math.PI*2),dist=this.range(2,7);
              const x=boss.x+Math.sin(dir)*dist,z=boss.z+Math.cos(dir)*dist,feet=this.floor(x,z,boss.y-EYE,1);
              if(!this.blocked(x,z,feet)){guard.x=x;guard.z=z;guard.y=feet+EYE;break}
            }
          }
        }
      }
    }
  }
  private move(e:SimEntity, dx:number,dz:number,dt:number,jump:boolean) {
    const height=onlineActorHeight(e.bot?e.botType:undefined), radius=e.bot?Math.max(.2,height*.14):RADIUS;
    let feet=e.y-EYE;
    const currFloor=this.floor(e.x,e.z,feet);
    if(jump&&Math.abs(currFloor-feet)<.07&&e.vy<=.02)e.vy=6.1;
    const steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.14));
    for(let n=0;n<steps;n++){
      for(const axis of [0,1]){
        const x=e.x+(axis===0?dx/steps:0),z=e.z+(axis===1?dz/steps:0);
        const floor=this.floor(x,z,feet);
        if(floor>feet+STEP+.02)continue;
        if(!this.blocked(x,z,Math.max(feet,floor),height,radius)){e.x=x;e.z=z;if(floor>feet&&e.vy<=0)feet=floor}
      }
    }
    const old=feet;
    e.vy-=15*dt;
    feet+=e.vy*dt;
    if(e.vy>0)for(const b of this.near(e.x,e.z,radius)){
      if(sphere(e.x,e.z,b,radius)&&old+height<=b.base+.025&&feet+height>=b.base){feet=b.base-height-.025;e.vy=0;break}
    }
    const floor=this.floor(e.x,e.z,old,e.vy<=0?.035:0);
    if(e.vy<=0&&feet<=floor){feet=floor;e.vy=0}
    e.y=feet+EYE;
  }
  private aircraft(e:SimEntity, dt:number, jump:boolean) {
    if(e.phase==='bus'){
      e.x=this.busX;e.z=battleBus.z + (e.id%7-3)*1.25;e.y=battleBus.y+EYE;e.vy=0;
      if(jump||this.age>=this.busTravel||(e.bot&&this.age>=e.jumpAt)){
        e.phase='fall';
        if(e.bot){const dx=e.goalX-e.x,dz=e.goalZ-e.z,d=Math.hypot(dx,dz);
          if(d>1640){e.goalX=e.x+dx/d*1640;e.goalZ=e.z+dz/d*1640}
        }
      }
      return;
    }
    if(e.phase==='fall'&&jump)e.phase='chute';
    const f=Number(!!(e.input.buttons&Buttons.Forward))-Number(!!(e.input.buttons&Buttons.Back)),r=Number(!!(e.input.buttons&Buttons.Right))-Number(!!(e.input.buttons&Buttons.Left));
    let vx=Math.sin(e.yaw)*f+Math.cos(e.yaw)*r,vz=-Math.cos(e.yaw)*f+Math.sin(e.yaw)*r;
    if(e.bot){vx=e.goalX-e.x;vz=e.goalZ-e.z;e.yaw=Math.atan2(vx,-vz)}
    const n=Math.hypot(vx,vz)||1,sp=e.phase==='chute'?100:145,step=e.bot?Math.min(sp*dt,n):sp*dt;
    e.x=clamp(e.x+vx/n*step,-3000,3000);e.z=clamp(e.z+vz/n*step,-3000,3000);
    const g=this.floor(e.x,e.z,700,0)+EYE;
    if(e.y-g<95)e.phase='chute';
    e.vy=e.phase==='chute'?-14:-65;e.y+=e.vy*dt;
    if(e.y<=g){e.y=g;e.vy=0;e.phase='ground'}
  }
  private applyInput(e:SimEntity,dt:number) {
    const f=e.input,pressed=e.pending;e.pending=0;e.ack=f.seq;
    const bits=!e.bot&&this.tick-e.lastInputTick>this.settings.tickRate*.25?0:f.buttons;
    e.yaw=f.yaw;e.pitch=f.pitch;
    if(e.phase!=='ground'){if(this.royale)this.aircraft(e,dt,!!(pressed&Buttons.Jump));return}
    if(f.weapon!==-1&&e.weapon!==f.weapon&&e.unlocked.includes(f.weapon)&&this.settings.mode!=='gun'){e.weapon=f.weapon;e.reload=0;e.cool=Math.max(e.cool,.16);e.aimSpread=0}
    if(f.build>=0&&this.royale){e.activeBuild=f.build;e.pickaxe=false;f.build=-1}
    f.weapon=-1;
    if(this.royale&&pressed&Buttons.Pickaxe){e.pickaxe=!e.pickaxe;e.activeBuild=0;e.reload=0}
    if(this.royale&&pressed&Buttons.Rotate)e.rotation=(e.rotation+1)%4;
    if(this.royale&&pressed&Buttons.Edit)this.edit(e);
    if(this.royale&&pressed&Buttons.Interact)this.takeLoot(e);
    if(this.royale&&pressed&Buttons.Drop&&e.weapon!==4&&e.unlocked.includes(e.weapon)){
      const item=e.weapon;this.drop(e.x,e.y-EYE,e.z,item,undefined,e.rarities[item]);
      e.unlocked=e.unlocked.filter(w=>w!==item);e.unlockedMask=(e.unlockedMask&~(1<<item))>>>0;
      e.ammo[item]=0;e.supplies[item]=0;e.rarities[item]=0;e.weapon=4;e.reload=0;
    }
    if(pressed&Buttons.Dash&&e.dash<=0){e.dash=2.4;e.dashTime=.17}
    let forward=Number(!!(bits&Buttons.Forward))-Number(!!(bits&Buttons.Back));
    const right=Number(!!(bits&Buttons.Right))-Number(!!(bits&Buttons.Left));
    if(e.dashTime>0&&!forward&&!right)forward=1;
    const n=Math.hypot(forward,right)||1;
    const velocity=e.dashTime>0?16:bits&Buttons.Sprint&&!(bits&(Buttons.Fire|Buttons.Aim))?9.6:6;
    const sp=velocity*dt*(this.royale?(this.base(e.x,e.z)<1?1.25:2.7):1);
    this.move(e,(Math.sin(e.yaw)*forward+Math.cos(e.yaw)*right)*sp/n,(-Math.cos(e.yaw)*forward+Math.sin(e.yaw)*right)*sp/n,dt,!!(pressed&Buttons.Jump));
    if((bits|pressed)&Buttons.Reload)this.startReload(e);
    if(((bits|pressed)&Buttons.Fire)&&(e.activeBuild||e.pickaxe||weapons[e.weapon].auto||pressed&Buttons.Fire)){
      if(e.pickaxe)this.pick(e);else if(e.activeBuild)this.place(e,e.activeBuild as Kind);else this.fire(e,f.tick??this.tick,!!(bits&Buttons.Aim),!!(forward||right));
    }
  }
  private startReload(e:SimEntity) {
    const w=weapons[e.weapon];if(e.reload>0||e.ammo[e.weapon]>=w.max||e.supplies[e.weapon]<=0||e.pickaxe||e.activeBuild)return;
    e.reload=w.reload;
    this.events.push({type:'reload',actor:e.id,value:w.reload});
  }
  private timers(e:SimEntity,dt:number) {
    e.cool=Math.max(0,e.cool-dt);e.dash=Math.max(0,e.dash-dt);e.dashTime=Math.max(0,e.dashTime-dt);
    e.aimSpread=Math.max(0,e.aimSpread-dt*(e.cool>0?.018:.105));
    e.insta=Math.max(0,e.insta-dt);e.rapid=Math.max(0,e.rapid-dt);e.double=Math.max(0,e.double-dt);
    if(e.reload>0){e.reload-=dt;if(e.reload<=0){
      e.reload=0;const quantity=Math.min(weapons[e.weapon].max-e.ammo[e.weapon],e.supplies[e.weapon]);
      e.ammo[e.weapon]+=quantity;e.supplies[e.weapon]-=quantity;
    }}
  }
  private hostile(a:SimEntity,b:SimEntity) {
    return a.id!==b.id&&!(a.team>0&&a.team===b.team)&&!( !this.settings.humansOnly&&!this.royale&&teamModes.has(this.settings.mode)&&a.bot===b.bot);
  }
  private closestTarget(e:SimEntity,reach:number) {
    let nearest:SimEntity|undefined,dist=reach;
    for(const other of this.agents.query(e.x-reach,e.x+reach,e.z-reach,e.z+reach)){
      if(other.phase!=='ground'||!this.hostile(e,other))continue;
      const d=Math.hypot(other.x-e.x,other.z-e.z);
      if(d<dist){dist=d;nearest=other}
    }
    return nearest;
  }
  private closeLoot(e:SimEntity,r:number,validateReach=false) {
    let pick:Loot|undefined,dist=r;
    for(const item of this.caches.values()){if(item.used)continue;
      if(item.type==='health'&&e.hp>=e.maxHp||item.type==='armor'&&e.armor>=100)continue;
      const d=Math.hypot(e.x-item.x,e.z-item.z);
      if(d<dist&&Math.abs(e.y-EYE-item.y)<3){
        if(validateReach){
          const dx=item.x-e.x,dy=item.y+.36-e.y,dz=item.z-e.z,reach=Math.hypot(dx,dy,dz);
          if(reach>0&&this.geometryHit([e.x,e.y,e.z],[dx/reach,dy/reach,dz/reach],reach).distance<reach-.06)continue;
        }
        pick=item;dist=d
      }
    }
    return pick;
  }
  private botStep(e:SimEntity,dt:number) {
    if(e.phase!=='ground'){this.aircraft(e,dt,false);return}
    const bot=e.botType,w=weapons[e.weapon];
    if(e.reload<=0&&e.ammo[e.weapon]===0){
      if(e.supplies[e.weapon]>0)this.startReload(e);
      else if(this.royale){const next=e.unlocked.find(i=>e.ammo[i]>0||e.supplies[i]>0); if(next!==undefined)e.weapon=next}
      else e.supplies[e.weapon]=w.max*3;
    }
    e.behavior-=dt;
    if(e.behavior<=0){
      const close=this.closestTarget(e,this.royale?58:86);
      e.target=close?.id??0;
      e.behavior=this.range(close?.bot ? .15 : .1,close?.bot ? .32 : .2);
      if(this.royale&&!close)e.behavior=this.range(.45,1.05);
      if(!this.royale&&!close)e.target=[...this.entities.values()].find(q=>!q.bot&&q.phase==='ground'&&this.hostile(e,q))?.id??0;
      if(this.royale&&this.random()<.14&&e.reload<=0){
        const options=e.unlocked.filter(i=>e.ammo[i]>0);
        if(options.length)e.weapon=options[Math.floor(this.random()*options.length)];
      }
    }
    const threat=this.entities.get(e.target),enemy=threat&&threat.phase==='ground'?threat:undefined;
    let dx=e.goalX-e.x,dz=e.goalZ-e.z;
    const dEnemy=enemy?Math.hypot(enemy.x-e.x,enemy.z-e.z):Infinity;
    if(enemy){dx=enemy.x-e.x;dz=enemy.z-e.z}
    if(this.royale&&Math.hypot(e.x-this.zone.x,e.z-this.zone.z)>this.zone.radius*.88){dx=this.zone.x-e.x;dz=this.zone.z-e.z}
    else if(this.royale&&(!enemy||dEnemy>25||e.hp<35)){
      const item=this.closeLoot(e,enemy?12:30);
      if(item){dx=item.x-e.x;dz=item.z-e.z;if(Math.hypot(dx,dz)<4)this.takeLoot(e)}
      else if(!enemy&&Math.hypot(dx,dz)<20){e.goalX=this.zone.x+Math.cos(e.botSeed*20+this.age*.03)*this.zone.radius*.58;e.goalZ=this.zone.z+Math.sin(e.botSeed*20+this.age*.03)*this.zone.radius*.58}
    }
    if(e.hp<40&&enemy&&dEnemy<12){dx=-dx;dz=-dz}
    let len=Math.hypot(dx,dz);
    if(len>=.1){
      let angle=Math.atan2(dx,-dz),feet=e.y-EYE;
      const speed=(this.royale?clamp(dEnemy/9,5,14):arenaBot[bot].speed+Math.min(1.7,this.wave*.08))*dt*[.8,1,1.15][clamp(Math.trunc(this.settings.difficulty??1),0,2)];
      if(enemy&&dEnemy<(this.royale?6:1.2)&&e.hp>=40)len=0;
      const probe=(a:number)=>this.blocked(e.x+Math.sin(a)*.67,e.z-Math.cos(a)*.67,feet+.14);
      let jump=false;
      if(probe(angle)){
        const sign=e.botSeed>.5?1:-1;
        const best=[.5,-.5,.95,-.95,1.5,-1.5,2.1,-2.1].map(a=>angle+a*sign).find(a=>!probe(a));
        if(best!==undefined)angle=best;else {jump=true;if(this.royale&&enemy&&e.cool<=0){if(e.botSeed>.8)this.place(e,3);else if(e.hp<40)this.place(e,1);else if(e.botSeed<.08)this.pick(e)}}
      }
      const m=Math.min(speed,len);
      this.move(e,Math.sin(angle)*m,-Math.cos(angle)*m,dt,jump);e.yaw=angle;
    }else this.move(e,0,0,dt,false);
    if(!enemy||e.cool>0||e.reload>0)return;
    if(!this.royale&&dEnemy<1.3&&Math.abs(e.y-enemy.y)<.9){e.cool=1.05;this.damage(enemy,(bot===5?23:bot===1?13:7)*.85,e);return}
    if(dEnemy>(this.royale?43:bot===5?16:11)||(!this.royale&&![2,4,5,6].includes(bot)))return;
    const x=enemy.x-e.x,z=enemy.z-e.z,y=enemy.y-e.y-.22;
    const distance=Math.hypot(x,y,z),d:Vector=[x/distance,y/distance,z/distance];
    if(this.geometryHit([e.x,e.y,e.z],d,distance).distance<distance-.21)return;
    e.yaw=Math.atan2(x,-z)+this.range(-.055,.055);
    e.pitch=Math.atan2(y,Math.hypot(x,z))+this.range(-.05,.05);
    this.fire(e,this.tick,false,true);
    e.cool=Math.max(e.cool,this.range(.75,1.35));
  }
  private raySolid(s:Solid,o:Vector,d:Vector,limit:number) {
    let t=uprightRay(o,d,s.x,s.base+s.h/2,s.z,s.w,s.h,s.d,limit);
    if(!Number.isFinite(t))return t;
    if(s.slope||s.build?.kind===5){
      let x=o[0]+d[0]*t,z=o[2]+d[2]*t,y=o[1]+d[1]*t;
      if(y>top(s,x,z)+.01){
        const dt=.10;
        let found=false;for(let i=0;i<90&&t<limit;i++){
          if(Math.abs(x-s.x)>s.w/2+.06||Math.abs(z-s.z)>s.d/2+.06||y<s.base-.07)break;
          if(y<=top(s,x,z)+.015){found=true;break}
          t+=dt;x=o[0]+d[0]*t;y=o[1]+d[1]*t;z=o[2]+d[2]*t;
        }if(!found)return Infinity;
      }
    }
    if(s.build?.kind===1&&s.build.edit){
      const y=o[1]+d[1]*t-s.base,c=s.w>s.d?o[0]+d[0]*t-s.x:o[2]+d[2]*t-s.z;
      if(Math.abs(c)<.58&&(s.build.edit===1?y>.95&&y<2.1:y>=0&&y<2.35))return Infinity;
    }
    return t;
  }
  private geometryHit(o:Vector,d:Vector,max:number) {
    let distance=max,solid:Solid|undefined;
    // Walk only the crossed horizontal cells (with overlap around each sample).
    const line=new Set<Solid>();
    const length=Math.hypot(d[0],d[2])*max, n=Math.max(1,Math.ceil(length/8));
    for(let i=0;i<=n;i++){const t=max*i/n,x=o[0]+d[0]*t,z=o[2]+d[2]*t;for(const b of this.near(x,z,4.1))line.add(b)}
    for(const s of line){const t=this.raySolid(s,o,d,distance);if(t<distance){distance=t;solid=s}}
    if(this.royale){const n=Math.max(1,Math.ceil(distance/Math.min(3,Math.max(.15,distance/8))));
      for(let i=1;i<=n;i++){const t=distance*i/n,x=o[0]+d[0]*t,z=o[2]+d[2]*t,y=o[1]+d[1]*t;if(y<=this.base(x,z)){distance=t;solid=undefined;break}}
    }else if(d[1]<0&&-o[1]/d[1]<distance){distance=-o[1]/d[1];solid=undefined}
    return {distance,solid};
  }
  private actorHit(attacker:SimEntity,o:Vector,d:Vector,limit:number,rewind:number) {
    let target:SimEntity|undefined, distance=limit,head=false;
    let old:Trace['players']|undefined;
    if(rewind<this.tick)for(let i=this.history.length-1;i>=0;i--)if(this.history[i].tick<=rewind){old=this.history[i].players;break}
    const endX=o[0]+d[0]*limit,endZ=o[2]+d[2]*limit;
    const cand=this.agents.query(Math.min(o[0],endX)-5,Math.max(o[0],endX)+5,Math.min(o[2],endZ)-5,Math.max(o[2],endZ)+5);
    for(const e of cand){
      if(e.phase!=='ground'||!this.hostile(attacker,e))continue;
      const p=old?.get(e.id);const use=p?.phase==='ground'&&p.generation===e.generation?p:e;
      const kind=e.bot?e.botType:-1;
      const hit=characterHit(o,d,use.x,use.y-EYE,use.z,Math.PI-use.yaw,onlineActorHeight(e.bot?kind:undefined),kind,distance);
      if(hit.distance<distance){target=e;distance=hit.distance;head=hit.head}
    }
    return {target,distance,head};
  }
  private fire(e:SimEntity,rewind:number,aim:boolean,moving:boolean) {
    if(e.cool>0||e.reload>0)return;
    const w=weapons[e.weapon];
    if(e.ammo[e.weapon]<=0){this.startReload(e);return}
    e.ammo[e.weapon]--; e.cool=w.delay*(e.rapid>0?.6:1);
    const p:Vector=[e.x,e.y-.02,e.z];
    const spread=(w.spread+e.aimSpread)*(moving?1.9:1)*(aim?.37:1)*(Math.abs(e.vy)>.6?2.3:1);
    e.aimSpread=Math.min(.09,e.aimSpread+w.spread*.30);
    const head=e.bot?1.5:clamp(finite(this.settings.headshotMultiplier??w.head,w.head),1,10);
    const damage=e.bot?this.royale?Math.min(w.dmg,27):e.botType===5?12:e.botType===6?6:4:w.dmg*(1+(e.rarities[e.weapon]??0)*.05);
    if(!e.bot||Math.hypot(e.x,e.z)%3<1)this.events.push({type:'shot',actor:e.id,value:e.weapon,x:p[0],y:p[1],z:p[2]});
    for(let pellet=0;pellet<w.pellets;pellet++){
      const d=direction(e.yaw+this.range(-spread,spread),e.pitch+this.range(-spread,spread));
      if(w.flight&&w.flight>0){
        const b=this.projectilePool.pop()??{} as Projectile;
        Object.assign(b,{actor:e.id,x:p[0],y:p[1],z:p[2],vx:d[0]*w.flight,vy:d[1]*w.flight,vz:d[2]*w.flight,gravity:w.arc??2,
          range:w.reach??w.range*2,distance:0,damage,falloff:w.range,head,area:0,back:rewind});
        if(this.activeProjectiles.length<4096)this.activeProjectiles.push(b);
      }else this.impact(e,p,d,Math.min(this.royale?220:190,w.reach??Math.max(32,w.range*2.7)),damage,w.range,head,rewind,0);
    }
  }
  private impact(e:SimEntity,o:Vector,d:Vector,limit:number,damage:number,range:number,mult:number,rewind:number,already:number) {
    const world=this.geometryHit(o,d,limit);
    const target=this.actorHit(e,o,d,world.distance,rewind);
    if(target.target){
      const boss=target.target.bot&&target.target.botType===5;
      const n=e.insta>0&&!boss?target.target.hp+target.target.armor:Math.round((target.head?mult:1)*damage*(e.insta>0?2:1)*(1-.55*clamp((already+target.distance-range)/range,0,1)));
      this.damage(target.target,n,e);
      this.events.push({type:'hit',actor:e.id,target:target.target.id,value:Math.round(n),x:o[0]+d[0]*target.distance,y:o[1]+d[1]*target.distance,z:o[2]+d[2]*target.distance});
      return true;
    }
    if(world.solid)this.damageSolid(world.solid,damage*.82,e);
    return world.distance<limit;
  }
  private projectiles(dt:number) {
    let count=0;
    for(const q of this.activeProjectiles){
      const e=this.entities.get(q.actor), v=Math.hypot(q.vx,q.vy,q.vz), distance=Math.min(q.range-q.distance,v*dt);
      if(!e||distance<=0){this.projectilePool.push(q);continue}
      const d:Vector=[q.vx/v,q.vy/v,q.vz/v];
      if(this.impact(e,[q.x,q.y,q.z],d,distance,q.damage,q.falloff,q.head,this.tick,q.distance)){
        this.projectilePool.push(q);continue;
      }
      q.x+=d[0]*distance;q.y+=d[1]*distance;q.z+=d[2]*distance;q.vy-=q.gravity*dt;q.distance+=distance;
      if(Math.abs(q.x)>this.half||Math.abs(q.z)>this.half||q.y<0||q.distance>=q.range){this.projectilePool.push(q);continue}
      this.activeProjectiles[count++]=q;
    }
    this.activeProjectiles.length=count;
  }
  private damage(e:SimEntity,n:number,attacker?:SimEntity,pierce=false) {
    if(e.phase!=='ground'||n<=0)return;
    const absorbed=pierce?0:Math.min(e.armor,n*.65);
    e.armor=Math.max(0,e.armor-absorbed);e.hp=Math.max(0,e.hp-n+absorbed);
    if(e.hp>0)return;
    e.phase='dead';e.respawn=this.royale||(this.settings.humansOnly?this.settings.mode==='elimination':teamModes.has(this.settings.mode))?Infinity:3.2;
    if(attacker&&attacker!==e){attacker.kills++;attacker.score+=(e.bot?arenaBot[e.botType].points:100)*(attacker.double>0?2:1)}
    this.events.push({type:'kill',actor:attacker?.id??0,target:e.id,value:attacker?.weapon??0,x:e.x,y:e.y,z:e.z});
    if(e.bot&&e.botType===5)this.bossKills++;
    if(this.royale){
      if(e.unlocked.length>1){const drop=e.weapon===4?(e.unlocked.find(i=>i!==4)??4):e.weapon;this.drop(e.x,e.y-EYE,e.z,drop,undefined,e.rarities[drop])}
      this.drop(e.x+.7,e.y-EYE,e.z,-1,'ammo');this.drop(e.x-.7,e.y-EYE,e.z,-1,'armor');
      if(this.random()<.5)this.drop(e.x,e.y-EYE,e.z+.9,-1,'health');
    }else if(e.bot){
      if(e.botType===5)for(let i=0;i<lootKinds.length;i++)this.drop(e.x+Math.sin(i)*1.5,e.y-EYE,e.z+Math.cos(i)*1.5,-1,lootKinds[i]);
      else if(this.random()<.55)this.drop(e.x,e.y-EYE,e.z,-1,lootKinds[Math.floor(this.random()*lootKinds.length)]);
    }
    if(attacker&&this.settings.mode==='gun'){const stage=Math.min(weapons.length-1,Math.floor(attacker.kills/4));if(stage!==attacker.weapon){attacker.weapon=stage;attacker.ammo[stage]=weapons[stage].max;attacker.supplies[stage]=weapons[stage].max*3;attacker.reload=0}}
  }
  private takeLoot(e:SimEntity) {
    const item=this.closeLoot(e,this.royale?5:1.2,true);if(!item)return;
    if(item.weapon>=0){
      const w=weapons[item.weapon];if(!w)return;
      if(!e.unlocked.includes(item.weapon)){e.unlocked.push(item.weapon);e.unlockedMask=(e.unlockedMask|(1<<item.weapon))>>>0}
      e.ammo[item.weapon]=w.max;e.supplies[item.weapon]=Math.min(w.max*8,e.supplies[item.weapon]+w.max*3);e.rarities[item.weapon]=Math.max(e.rarities[item.weapon],item.rarity);
      e.armor=Math.min(100,e.armor+15);
      e.weapon=item.weapon;e.reload=0;
    }else if(item.type==='health')e.hp=Math.min(e.maxHp,e.hp+40);
    else if(item.type==='armor')e.armor=Math.min(100,e.armor+45);
    else if(item.type==='ammo')for(const i of e.unlocked)e.supplies[i]=Math.min(weapons[i].max*8,e.supplies[i]+weapons[i].max);
    else if(item.type==='insta')e.insta=14;
    else if(item.type==='rapid')e.rapid=14;
    else if(item.type==='double')e.double=18;
    item.used=true;
    this.events.push({type:'loot',actor:e.id,target:item.id,value:item.weapon,x:item.x,y:item.y,z:item.z});
  }
  private rotation(e:SimEntity){return (Math.round(e.yaw/(Math.PI/2))+e.rotation+8)%4}
  private candidate(e:SimEntity,kind:Kind):Solid {
    const rotation=this.rotation(e),dirX=[0,1,0,-1][rotation],dirZ=[-1,0,1,0][rotation];
    const reach=e.pitch<-.55?2.45:3.75,feet=e.y-EYE;
    let x=Math.round((e.x+Math.sin(e.yaw)*reach)/GRID)*GRID,z=Math.round((e.z-Math.cos(e.yaw)*reach)/GRID)*GRID;
    const standing=[...this.near(e.x,e.z)].find(s=>s.slope&&s.build&&s.build.rotation===rotation&&Math.abs(top(s,e.x,e.z)-feet)<.40&&sphere(e.x,e.z,s,.04));
    if(standing&&kind!==1&&feet>standing.base+.45){x=standing.x+dirX*GRID;z=standing.z+dirZ*GRID}
    const groundTop=Math.max(this.base(x,z),this.base(x-1.5,z-1.5),this.base(x+1.5,z-1.5),this.base(x+1.5,z+1.5),this.base(x-1.5,z+1.5));
    const lowX=x-dirX*1.5,lowZ=z-dirZ*1.5,lowGround=Math.max(this.base(lowX,lowZ),this.base(lowX+dirZ*1.5,lowZ+dirX*1.5),this.base(lowX-dirZ*1.5,lowZ-dirX*1.5));
    const ground=kind===3?lowGround:groundTop;
    let level=ground+(kind===2?.12:0);
    const elevations=[...this.near(x,z,3.7)].filter(s=>s.build&&s.build.kind!==1&&Math.abs(x-s.x)<=(s.w+GRID)/2+.05&&Math.abs(z-s.z)<=(s.d+GRID)/2+.05)
      .map(s=>s.base+s.h).filter(h=>h>=ground-.1&&Math.abs(h-feet)<1.4).sort((a,b)=>Math.abs(a-feet)-Math.abs(b-feet));
    if(elevations.length)level=Math.max(ground,elevations[0]);
    if(standing&&kind!==1&&feet>standing.base+.45)level=Math.max(level,standing.base+standing.h);
    let w=GRID,d=GRID,h:number=GRID,base=level,slope=0,axis='z';
    if(kind===1){x-=dirX*1.5;z-=dirZ*1.5;w=dirX?WALL:GRID;d=dirX?GRID:WALL;base=Math.max(this.base(x,z),elevations[0]??this.base(x,z))}
    if(kind===2){h=WALL;base-=WALL}
    if(kind===3){axis=dirX?'x':'z';slope=dirX||dirZ}
    if(kind===4){h=WALL;base=Math.max(level,feet)+GRID-WALL}
    if(kind===5){h=1.5}
    const hp=kind===1?150:120;
    return {id:this.structureSerial,x,z,w,d,h,base,slope,axis,mat:'built',hp,owner:e.id,placed:this.age,build:{id:this.structureSerial,x,z,y:base,kind,rotation,hp}};
  }
  private supported(b:Solid){
    const terrainSupport= Math.max(this.base(b.x,b.z),this.base(b.x-b.w*.49,b.z-b.d*.49),this.base(b.x+b.w*.49,b.z+b.d*.49));
    if(b.base<=terrainSupport+.35)return true;
    return [...this.near(b.x,b.z,4)].some(a=>a!==b&&Math.abs(a.x-b.x)<(a.w+b.w)/2+.2&&Math.abs(a.z-b.z)<(a.d+b.d)/2+.2&&
      Math.abs(a.base+a.h-b.base)<.55&&(a.placed??-1)<(b.placed??this.age)+.0001);
  }
  private place(e:SimEntity,kind:Kind) {
    if(!this.royale||e.phase!=='ground'||e.cool>0)return false;
    const b=this.candidate(e,kind);
    if(Math.abs(b.x)+b.w/2>this.half-1||Math.abs(b.z)+b.d/2>this.half-1||Math.hypot(b.x-e.x,b.z-e.z)>7)return false;
    const neighbors=this.near(b.x,b.z,3);
    const allBuilt=this.structures.size>5200;
    if(allBuilt||!this.supported(b)||[...neighbors].some(s=>overlaps(s,b))){e.cool=.10;return false}
    const collision=[...this.agents.query(b.x-2,b.x+2,b.z-2,b.z+2)].some(q=>q.phase==='ground'&&sphere(q.x,q.z,b,RADIUS)&&b.base<q.y-EYE+HEIGHT-.015&&top(b,q.x,q.z)>q.y-EYE+.025);
    if(collision){e.cool=.10;return false}
    this.structureSerial++;this.addSolid(b);e.cool=.16;
    this.events.push({type:'build',actor:e.id,target:b.id,value:kind,x:b.x,y:b.base,z:b.z});
    return true;
  }
  private edit(e:SimEntity) {
    const hit=this.geometryHit([e.x,e.y,e.z],direction(e.yaw,e.pitch),6).solid;
    if(!hit?.build||hit.owner!==e.id||hit.build.kind!==1)return;
    hit.build.edit=((hit.build.edit??0)+1)%3;
    this.events.push({type:'build',actor:e.id,target:hit.id,value:hit.build.kind,x:hit.x,y:hit.base,z:hit.z});
  }
  private damageSolid(s:Solid,n:number,actor:SimEntity) {
    if(!Number.isFinite(s.hp))return;
    s.hp=Math.max(0,s.hp-n);if(s.build)s.build.hp=s.hp;
    if(s.hp>0)return;
    const affected=[...this.near(s.x,s.z,4)];
    this.deleteSolid(s);this.events.push({type:'destroy',actor:actor.id,target:s.id,x:s.x,y:s.base,z:s.z});
    if(s.mat==='crate')this.drop(s.x,s.base,s.z,Math.floor(this.random()*weapons.length));
    for(const a of affected)if(a.build&&a.base>s.base+.1&&!this.supported(a))this.damageSolid(a,a.hp,actor);
  }
  private pick(e:SimEntity) {
    if(e.cool>0||!this.royale)return;
    e.cool=.37;
    const o:Vector=[e.x,e.y,e.z],d=direction(e.yaw,e.pitch),g=this.geometryHit(o,d,5);
    const p=this.actorHit(e,o,d,g.distance,this.tick);
    if(p.target){this.damage(p.target,25,e);this.events.push({type:'hit',actor:e.id,target:p.target.id,value:25});return}
    if(g.solid){this.damageSolid(g.solid,50,e);return}
    const loot=this.closeLoot(e,4.2);if(loot&&loot.weapon>=0)this.takeLoot(e);
  }
  private finish(winner:number|undefined) {
    if(this.ended)return;
    this.winner=winner;this.ended=true;
    this.events.push({type:'match',actor:winner??0});
  }
  private checkEnd() {
    const living=[...this.entities.values()].filter(e=>e.phase!=='dead'), humans=living.filter(e=>!e.bot);
    if(this.royale){
      if(this.age>4&&living.length>0&&new Set(living.map(e=>e.team>0?'T'+e.team:'P'+e.id)).size===1)this.finish(humans[0]?.id??living[0].id);
      if(!living.length)this.finish(undefined);
      return;
    }
    const humanAll=[...this.entities.values()].filter(e=>!e.bot).sort((a,b)=>b.kills-a.kills||b.score-a.score);
    const best=humanAll[0];
    if(teamModes.has(this.settings.mode)&&humanAll.length>0&&humans.length===0){ this.finish(undefined);return }
    switch(this.settings.mode){
      case 'elimination':if(this.settings.humansOnly){
        if(new Set(humans.map(e=>e.team>0?'T'+e.team:'P'+e.id)).size<=1)this.finish(humans[0]?.id);
      }else if(!this.queue&&!living.some(e=>e.bot))this.finish(best?.id);break;
      case 'timed':if(best?.kills>=35)this.finish(best.id);else if(this.age>=this.roundMax)this.finish(best?.id);break;
      case 'boss':if(this.bossKills>=3)this.finish(best?.id);break;
      case 'gun': {const e=[...this.entities.values()].find(q=>q.kills>=weapons.length*4);if(e)this.finish(e.id);break}
      case 'deathmatch':if(this.age>=this.roundMax||best?.kills>=35)this.finish(best?.id);break;
    }
  }
  step(dt:number) {
    this.events=[];
    if(this.ended)return;
    dt=clamp(finite(dt),0,.1);if(dt<=0)return;
    this.tick++;this.age+=dt;
    this.prepareBots(dt);
    this.agents.cells.clear();
    for(const e of this.entities.values())if(e.phase==='ground')this.agents.add(e,e.x,e.x,e.z,e.z);
    const p=clamp((this.age-50)/330,0,1);
    if(this.royale){this.zone={x:200*p,z:-150*p,radius:2900*(1-p)**1.35+18*p}}
    const history=new Map<number,{x:number;y:number;z:number;yaw:number;phase:Phase;generation:number}>();
    for(const e of this.entities.values()){
      if(e.phase==='dead'){
        e.respawn-=dt;
        if(!this.royale&&!e.bot&&e.respawn<=0){
          this.resetPlayer(e,e.id);
          if(this.settings.humansOnly&&e.hp>0)this.agents.add(e,e.x,e.x,e.z,e.z);
        }
        continue;
      }
      const x=e.x,z=e.z,phase=e.phase;
      this.timers(e,dt);
      if(e.bot)this.botStep(e,dt);else this.applyInput(e,dt);
      if(phase==='ground'&&(e.phase!=='ground'||Math.floor(x/24)!==Math.floor(e.x/24)||Math.floor(z/24)!==Math.floor(e.z/24)))this.agents.remove(e,x,x,z,z);
      if(e.phase==='ground')this.agents.add(e,e.x,e.x,e.z,e.z);
      if(this.royale&&e.phase==='ground'&&Math.hypot(e.x-this.zone.x,e.z-this.zone.z)>this.zone.radius)this.damage(e,dt*(e.bot?1.3+p*6:2+p*8),undefined,true);
      if(!this.royale&&e.phase==='ground'&&(!e.bot||this.tick%8===e.id%8))this.takeLoot(e);
      e.mag=e.ammo[e.weapon];e.reserve=e.supplies[e.weapon];
      history.set(e.id,{x:e.x,y:e.y,z:e.z,yaw:e.yaw,phase:e.phase,generation:e.generation});
    }
    this.projectiles(dt);
    this.history.push({tick:this.tick,players:history});if(this.history.length>Math.ceil(this.settings.tickRate*.16)+3)this.history.shift();
    if(this.tick%this.settings.tickRate===0)for(const [id,q] of this.caches)if(q.expires!==undefined&&q.expires<=this.age)this.caches.delete(id);
    this.checkEnd();
  }
  snapshot(observerId?:number):Snapshot {
    const entities:NetEntity[]=[];
    for(const e of this.entities.values())entities.push({id:e.id,name:e.name,x:e.x,y:e.y,z:e.z,yaw:e.yaw,pitch:e.pitch,phase:e.phase,hp:e.hp,armor:e.armor,bot:e.bot,team:e.team,weapon:e.weapon,mag:e.mag,reserve:e.reserve,score:e.score,kills:e.kills,
      ...(e.id===observerId?{vy:e.vy,reload:e.reload,unlocked:e.unlocked.slice(),unlockedMask:e.unlockedMask}:{})});
    const builds:NetBuild[]=[];
    for(const b of this.structures.values())if(b.build)builds.push({...b.build});
    const loot=[...this.caches.values()].map(({id,x,y,z,weapon,rarity,used})=>({id,x,y,z,weapon,rarity,used}));
    const bus=this.royale&&this.age<=this.busTravel?{x:this.busX,y:battleBus.y,z:battleBus.z}:undefined;
    return {tick:this.tick,ack:observerId===undefined?0:this.entities.get(observerId)?.ack??0,entities,builds,loot,zone:this.royale?{...this.zone}:undefined,bus,
      status:this.ended?'ended':'playing',winner:this.winner,events:[...this.events],destroyed:[...this.seenDestroyed],alive:entities.filter(e=>e.phase!=='dead').length,total:this.royale?Math.max(this.desiredBots,entities.length):entities.length,wave:this.wave,remaining:(this.settings.mode==='timed'||this.settings.mode==='deathmatch')?Math.max(0,this.roundMax-this.age):undefined};
  }
}
export const createMatch=(settings:MatchSettings)=>new Simulation(settings);
