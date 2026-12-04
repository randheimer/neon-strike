import { lobbyMapPicker, lobbyMaps, mapSelection, type MapPreview } from './lobby-map-picker';
import { maps as catalog } from '../shared/catalog';
import { decodeSnapshot, encodeInput, type InputFrame, type Snapshot } from '../shared/protocol';

export type Member = { id: number; name: string; ready: boolean; team: number; spectating: boolean; connected: boolean };
export type Room = { code: string; name: string; private: boolean; map: number; mode: string; bots: number; teams: number; host: number; status: string; members: Member[]; players?: number; maxPlayers?: number };
export type Match = { map: number; mode: string; tickRate: number; spectating?:boolean; bots?:number; teams?:number };
export type Chat = { id: number; name: string; text: string; at: number };
export type Score = { id: number; name?: string; kills?: number; score?: number; deaths?: number; team?:number; bot?:boolean; alive?:boolean };
export type MatchResult = { winner?: number; scores?: Score[] };
type LobbyChange = { map?: number; mode?: string; teams?: number };
type Wire =
  | { type: 'welcome'; id: number; token: string; tickRate: number; snapshotRate?: number; profile?: {name: string; matches?:number; wins?:number; kills?:number; score?:number} }
  | { type: 'lobby'; room: Room | null }
  | { type: 'rooms'; rooms: Room[] }
  | ({ type: 'match' } & Match)
  | ({ type: 'result' } & MatchResult)
  | ({ type: 'chat' } & Chat)
  | { type: 'scoreboard'; scores:Score[] }
  | { type: 'left' }
  | { type: 'spectate'; active:boolean }
  | { type: 'error'; message: string }
  | { type: 'pong'; sent: number };

const text = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] ?? c));
function storage(key: string, value?: string): string {
  try {
    if (value !== undefined) localStorage.setItem(key, value);
    return localStorage.getItem(key) ?? '';
  } catch { return ''; }
}
export type OnlinePage = 'network' | 'rooms' | 'lobby' | 'stats';
const modes = [['timed','Blitz'],['elimination','Elimination'],['gun','Gun Game'],['royale','Battle Royale']];
const opts = (pairs: readonly (readonly [string | number, string])[], selected: string | number) =>
  pairs.map(([id,label]) => `<option value="${text(id)}"${String(id)===String(selected)?' selected':''}>${text(label)}</option>`).join('');
const teams = [[1,'Solo'],[2,'Duo'],[4,'Squad']] as const;

export class Online {
  socket?: WebSocket;
  endpoint = '';
  id?: number;
  token?: string;
  room?: Room;
  match?: Match;
  result?: MatchResult;
  rooms: Room[] = [];
  messages: Chat[] = [];
  scoreboard:Score[]=[];
  spectating=false;
  latest?: Snapshot;
  ping?: number;
  missed = 0;
  attempted = 0;
  state: 'idle'|'connecting'|'online'|'reconnecting' = 'idle';
  page: OnlinePage = 'network';
  lastError = '';
  joinedGame = false;
  tickRate = 30;
  snapshotRate = 15;
  profile?: {name:string;matches?:number;wins?:number;kills?:number;score?:number};
  private lateStreak=0;
  private lastResync=0;
  onMatch?: (match: Match)=>void;
  onSnapshot?: (snapshot: Snapshot)=>void;
  onChange?: ()=>void;
  onResult?: (result: MatchResult)=>void;
  onChat?: (chat: Chat)=>void;
  private connectAt = 0;
  private pingAt = 0;
  private pingTimer?: ReturnType<typeof setInterval>;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private retries = 0;
  private name = '';
  private password = '';
  private ui?: HTMLElement;
  private maps: string[] = [];
  private preview: MapPreview = ()=>'';
  private rendered = new WeakMap<HTMLElement,string>();
  private mapDefault = 0;
  private modeDefault = 'timed';
  private enter?: () => void;

  get connected() { return this.state === 'online'; }
  get lateRate() { return this.attempted ? Math.round((this.missed / this.attempted)*100) : 0; }

  connect(rawName: string, password = '') {
    const name = rawName.trim();
    if (name.length < 2 || name.length > 24) { this.error('Spielername: 2 bis 24 Zeichen.'); return; }
    const url = new URL('/ws', location.origin);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.close(url.href !== this.endpoint || name !== this.name);
    this.endpoint = url.href; this.name = name; this.password = password;
    this.token=storage('ns-online-profile-'+name)||undefined;
    this.lastError = ''; this.retries = 0;
    storage('ns-online-name', name);
    this.open(false);
  }

  private open(resuming: boolean) {
    this.state = resuming ? 'reconnecting' : 'connecting';
    this.connectAt = performance.now();
    let ws: WebSocket;
    try { ws = new WebSocket(this.endpoint); }
    catch { this.state='idle'; this.error('Die Verbindung konnte nicht geöffnet werden.'); return; }
    this.socket = ws; ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      if (this.socket!==ws) return;
      ws.send(JSON.stringify({type:'hello', name:this.name, resume:this.token, password:this.password}));
    };
    ws.onmessage = event => {
      if(this.socket !== ws) return;
      if (event.data instanceof ArrayBuffer) {
        let next:Snapshot;
        try {next=decodeSnapshot(event.data,this.latest);}
        catch {
          const t=performance.now();
          if(t-this.lastResync>1500){this.lastResync=t;this.latest=undefined;this.send({type:'resync'});}
          return;
        }
        this.latest=next;
        this.onSnapshot?.(next);
        return;
      }
      if (typeof event.data !== 'string') return;
      let wire: Wire;
      try { wire = JSON.parse(event.data) as Wire; } catch { return; }
      this.handle(wire);
    };
    ws.onclose = event => {
      if(this.socket!==ws) return;
      this.socket = undefined; this.latest = undefined;
      if (this.pingTimer) clearInterval(this.pingTimer);
      if (event.code===1008&&event.reason==='Sitzung übernommen') { this.state='idle';this.error('Diese Sitzung ist in einem anderen Tab geöffnet.');return; }
      if (event.code===1008&&event.reason==='Serverpasswort') { this.state='idle';this.changed();return; }
      if (!this.token && !this.retries) {
        this.state='idle';
        if (!this.lastError) this.lastError = 'Server nicht erreichbar oder Verbindung abgelehnt.';
        this.changed(); return;
      }
      if (++this.retries > 8) { this.state='idle'; this.error('Verbindung verloren. Bitte erneut verbinden.'); return; }
      this.state='reconnecting'; this.lastError='Verbindung verloren. Erneuter Versuch …'; this.changed();
      this.retryTimer=setTimeout(()=>this.open(true),Math.min(8000,400*2**this.retries));
    };
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer=setInterval(()=>{
      const now=performance.now();
      if(this.socket!==ws) return;
      if (!this.connected) { if (now-this.connectAt>6000) ws.close(); return; }
      if(this.pingAt && now-this.pingAt>3500) { this.missed++; if(++this.lateStreak>=3){ws.close();return;} }
      else if(this.pingAt) return;
      this.pingAt=now; this.attempted++; this.send({type:'ping',sent:now});
      this.onChange?.();
    },2000);
    this.changed();
  }

  private handle(wire: Wire) {
    switch(wire.type) {
      case 'welcome':
        this.id=wire.id; this.token=wire.token;storage('ns-online-profile-'+this.name,wire.token); this.tickRate=wire.tickRate;this.snapshotRate=wire.snapshotRate??15;this.profile=wire.profile; this.state='online';
        this.pingAt=0;this.lateStreak=0; this.retries=0; this.lastError=''; this.send({type:'list'});
        break;
      case 'lobby':
        this.room=wire.room??undefined;
        if(!this.room) { this.match=undefined; this.joinedGame=false; this.latest=undefined; }
        break;
      case 'rooms': this.rooms=wire.rooms; break;
      case 'match':
        this.match=wire; this.result=undefined;this.scoreboard=[];this.spectating=!!wire.spectating; this.tickRate=wire.tickRate;
        this.latest=undefined;this.onMatch?.(wire); break;
      case 'scoreboard': this.scoreboard=wire.scores;this.onChange?.();return;
      case 'spectate': this.spectating=wire.active;break;
      case 'left': this.room=undefined;this.match=undefined;this.latest=undefined;this.scoreboard=[];this.joinedGame=false;break;
      case 'result': this.result=wire; this.onResult?.(wire); break;
      case 'chat':
        this.messages=[...this.messages.slice(-79),wire]; this.onChat?.(wire);
        break;
      case 'error': this.lastError=wire.message; break;
      case 'pong': {
        this.ping=Math.max(0,Math.round(performance.now()-wire.sent)); this.pingAt=0;this.lateStreak=0;
        this.onChange?.(); return;
      }
      default: return;
    }
    this.changed();
  }

  close(clear = true) {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    const ws=this.socket; this.socket=undefined; ws?.close();
    this.state='idle'; this.latest=undefined; this.ping=undefined; this.pingAt=0;
    this.missed=0; this.attempted=0;
    if(clear) {this.token=undefined; this.id=undefined; this.room=undefined; this.match=undefined; this.result=undefined; this.joinedGame=false; this.messages=[];}
  }

  private error(message: string) { this.lastError=message; this.changed(); }
  send(data: Record<string, unknown>) {
    if (this.socket?.readyState!==WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(data)); return true;
  }
  input(input: InputFrame) {
    if (!this.connected || this.socket?.readyState!==WebSocket.OPEN || this.socket.bufferedAmount>16384) return false;
    try {this.socket.send(encodeInput(input)); return true;} catch {return false;}
  }
  chat(message: string) {
    const content=message.trim().slice(0,140);
    return !!content && this.send({type:'chat',text:content});
  }
  configure(fields: LobbyChange) { this.send({type:'configure',...fields}); }

  mount(element: HTMLElement, maps: string[], selectedMap: number, selectedMode: string, enter: ()=>void, page?: OnlinePage, preview?: MapPreview) {
    this.ui=element; this.maps=maps; this.mapDefault=selectedMap; this.modeDefault=modes.some(([id])=>id===selectedMode)?selectedMode:"timed"; this.enter=enter;
    if(preview) this.preview=preview;
    if(page) this.page=page;
    this.paint();
  }
  show(page: OnlinePage) {
    this.page=page; this.lastError=''; this.paint();
    if (page==='rooms') this.send({type:'list'});
  }
  private changed() {
    this.refresh();
    this.onChange?.();
  }
  private paint() {
    const root=this.ui;
    if(!root?.isConnected) return;
    const nav = [['network','Multiplayer'],['rooms','Serverbrowser'],['lobby','Lobby'],['stats','Statistiken']];
    root.innerHTML=`<div class="ns-online"><header class="ns-online-title"><div><div class="eyebrow">NEON STRIKE / NETZWERK</div><h1>${nav.find(([id])=>id===this.page)?.[1]}</h1></div><b data-net-status role="status"></b></header><nav class="ns-online-nav" aria-label="Online-Menü">${nav.map(([id,s])=>`<button data-net-page="${id}"${id===this.page?' class="current" aria-current="page"':''}>${s}</button>`).join('')}</nav><p class="ns-online-error" data-net-error role="status"></p><div data-online-content></div></div>`;
    const content=root.querySelector<HTMLElement>('[data-online-content]');
    if(!content) return;
    if(this.page==='network') {
      content.innerHTML=`<div class="ns-online-stack"><form data-net-connect><h2>Multiplayer starten</h2><p>Wähle deinen Spielernamen. Der Browser merkt ihn sich für das nächste Mal.</p><div class="ns-online-fields"><label>Spielername<input name="name" required minlength="2" maxlength="24" autocomplete="nickname" value="${text(storage('ns-online-name'))}"></label><label data-net-server-password hidden>Serverpasswort<input name="password" type="password" autocomplete="off" disabled></label></div><button class="primary">Verbinden</button></form><div data-net-connected></div></div>`;
      void this.checkPasswordRequirement(content);
    } else if (this.page==='rooms') {
      content.innerHTML=`<div class="ns-online-stack"><div class="ns-online-split"><h2>Öffentliche Lobbys</h2><button data-net-act="refresh">Aktualisieren</button></div><div data-net-rooms></div><form data-net-join><h2>Mit Code beitreten</h2><label>Lobby-Code<input name="code" maxlength="10" required autocomplete="off"></label><button>Beitreten</button></form></div>`;
    } else if (this.page==='lobby') {
      content.innerHTML=`<div class="ns-online-stack"><div data-net-lobby></div><form data-net-create><h2>Neue Lobby</h2><div class="ns-online-fields"><label>Lobbyname<input name="name" maxlength="40" placeholder="Meine Arena"></label><label>Modus<select name="mode">${opts(modes.map(([a,b])=>[a,b] as const),this.modeDefault)}</select></label><label>Teamgröße<select name="teams">${opts(teams,1)}</select></label><label class="ns-online-check"><input type="checkbox" name="private"> Privat (nur mit Code)</label></div><div class="ns-map-field" data-create-map></div><button class="primary">Lobby erstellen</button></form><aside data-net-chat-panel hidden><h2>Lobby-Chat</h2><div data-net-chat aria-live="polite"></div><form data-net-chat-form class="ns-inline"><input name="text" aria-label="Nachricht" maxlength="140" placeholder="Nachricht …" required><button>Senden</button></form></aside></div>`;
    } else {
      content.innerHTML=`<div class="ns-online-stack"><div class="ns-online-split"><h2>Rangliste</h2><button data-net-act="stats">Laden</button></div><div data-net-stats>Statistiken werden geladen …</div></div>`;
      void this.stats();
    }
    root.onclick=e=>{
      const target=e.target;
      if(!(target instanceof Element)) return;
      const card=target.closest<HTMLButtonElement>('[data-lobby-map]');
      if(card){this.chooseLobbyMap(card);return;}
      const button=target.closest<HTMLElement>('[data-net-page],[data-net-act],[data-room-code]');
      if(!button) return;
      const page=button.dataset.netPage as OnlinePage|undefined;
      if(page){this.show(page); return;}
      if(button.dataset.roomCode){this.join(button.dataset.roomCode);return;}
      this.action(button.dataset.netAct ?? '');
    };
    root.onkeydown=e=>{
      if(e.key!=='Escape'||!(e.target instanceof Element))return;
      const picker=e.target.closest<HTMLDetailsElement>('[data-map-picker][open]');
      if(picker){e.preventDefault();e.stopPropagation();picker.open=false;picker.querySelector('summary')?.focus();}
    };
    root.onsubmit=e=>{
      const form=e.target;
      if(!(form instanceof HTMLFormElement)) return;
      e.preventDefault(); const f=new FormData(form);
      if('netConnect' in form.dataset) this.connect(String(f.get('name')??''),String(f.get('password')??''));
      else if('netJoin' in form.dataset) this.join(String(f.get('code')??''));
      else if('netCreate' in form.dataset) {
        if(!this.connected){this.error('Verbinde dich zuerst unter Multiplayer.');return;}
        this.send({type:'create',name:String(f.get('name')??''),map:Number(f.get('map')),mode:String(f.get('mode')),teams:Number(f.get('teams')),private:f.has('private')});
      } else if ('netChatForm' in form.dataset && this.chat(String(f.get('text')??''))) form.reset();
    };
    root.onchange=e=>{
      const input=e.target;
      if(!(input instanceof HTMLSelectElement)) return;
      if(input.name==='mode'&&input.form?.matches('[data-net-create]'))this.filterMapForm(input.form);
      const field=input.dataset.netField;
      if(field==='memberteam') this.send({type:'team',team:Number(input.value)});
      else if(field==='map'||field==='mode'||field==='teams') this.configure({[field]:field==='mode'?input.value:Number(input.value)});
    };
    const create=root.querySelector<HTMLFormElement>('[data-net-create]');if(create)this.filterMapForm(create);
    this.refresh();
  }

  private async checkPasswordRequirement(content: HTMLElement) {
    const label=content.querySelector<HTMLLabelElement>('[data-net-server-password]');
    const input=label?.querySelector('input');
    if(!label||!input)return;
    try {
      const res=await fetch('/api/server',{signal:AbortSignal.timeout(6000)});
      if(!res.ok||!(await res.json() as {passwordRequired?:boolean}).passwordRequired||!label.isConnected)return;
      label.hidden=false;
      input.disabled=false;
      input.required=true;
    } catch { /* The same-origin connection reports an unreachable server. */ }
  }

  private filterMapForm(form:HTMLFormElement){
    const mode=form.elements.namedItem('mode'),map=form.elements.namedItem('map');
    const field=form.querySelector<HTMLElement>('[data-create-map]');
    if(!(mode instanceof HTMLSelectElement)||!field)return;

    const current=map instanceof HTMLInputElement?Number(map.value):this.mapDefault;
    const isCompatible=lobbyMaps(mode.value).includes(current);
    field.innerHTML=lobbyMapPicker('create',mode.value,isCompatible?current:this.mapDefault,this.preview);


  }

  private chooseLobbyMap(card:HTMLButtonElement){
    const picker=card.closest<HTMLDetailsElement>('[data-map-picker]');
    const summary=picker?.querySelector('summary');
    const id=Number(card.dataset.lobbyMap), map=catalog[id];
    if(!picker||!summary||!map)return;
    picker.open=false;summary.focus();
    if(picker.dataset.mapPicker==='host'){
      if(this.room?.map!==id)this.configure({map:id});
      return;
    }
    const input=picker.closest('form')?.elements.namedItem('map');
    if(!(input instanceof HTMLInputElement))return;
    input.value=String(id);
    summary.innerHTML=mapSelection(id,this.preview);
    summary.setAttribute('aria-label','Karte auswählen: '+map.name);
    for(const option of picker.querySelectorAll<HTMLButtonElement>('[data-lobby-map]'))
      option.setAttribute('aria-pressed',String(option===card));
  }

  private action(action: string) {
    const me=this.room?.members.find(m=>m.id===this.id);
    switch(action) {
      case 'refresh': if(this.connected) this.send({type:'list'}); else this.error('Verbinde dich zuerst unter Multiplayer.'); break;
      case 'stats': void this.stats(); break;
      case 'leave': this.send({type:'leave'}); this.room=undefined; this.match=undefined; this.result=undefined; this.latest=undefined; this.joinedGame=false; this.messages=[]; this.refresh(); break;
      case 'disconnect': this.close(); this.refresh(); break;
      case 'ready': if(me) this.send({type:'ready',ready:!me.ready}); break;
      case 'spectate': if(me) this.send({type:'spectate',active:!me.spectating}); break;
      case 'start': this.send({type:'start'}); break;
      case 'enter': if(this.match) this.enter?.(); break;
      case 'rooms': this.show('rooms'); break;
      case 'lobby': this.show('lobby'); break;
      case 'copy':
        if(this.room) navigator.clipboard?.writeText(this.room.code).catch(()=>this.error('Kopieren nicht verfügbar. Der Code steht in der Lobby.'));
        break;
    }
  }

  private join(code: string) {
    if(!this.connected){this.error('Verbinde dich zuerst unter Multiplayer.');return;}
    this.send({type:'join',code:code.trim().toUpperCase()});
    this.show('lobby');
  }

  private refresh() {
    const root=this.ui;
    if(!root?.isConnected) return;
    const set=(selector:string, html:string) => {
      const el=root.querySelector<HTMLElement>(selector);
      if(el && this.rendered.get(el)!==html){el.innerHTML=html;this.rendered.set(el,html);}
    };
    set('[data-net-status]',this.connected?'Verbunden · '+text(this.profile?.name??this.name):this.state==='idle'?'Noch nicht verbunden':'Verbindung …');
    set('[data-net-error]',text(this.lastError));
    set('[data-net-connected]',this.connected?'<div class="ns-online-split"><button data-net-act="rooms">Serverbrowser öffnen</button><button data-net-act="lobby">Lobby öffnen</button><button data-net-act="disconnect">Trennen</button></div>':'');
    set('[data-net-rooms]',!this.connected?'<p>Kein Server verbunden.</p>':this.rooms.length?
      '<ul class="ns-online-list">'+this.rooms.map(r=>`<li><div><b>${text(r.name)}</b><small>${text(this.maps[r.map])} · ${text(modes.find(([v])=>v===r.mode)?.[1])} · ${r.players??r.members?.length??0} online</small></div><button data-room-code="${text(r.code)}">${r.status==='playing'?'Zuschauen':'Beitreten'}</button></li>`).join('')+'</ul>':'<p>Keine öffentliche Lobby gefunden.</p>');
    const room=this.room;
    const creation=root.querySelector<HTMLFormElement>('[data-net-create]'); if(creation) creation.hidden=!!room;
    const chatPanel=root.querySelector<HTMLElement>('[data-net-chat-panel]'); if(chatPanel) chatPanel.hidden=!room;
    if(room) {
      const me=room.members.find(m=>m.id===this.id), host=room.host===this.id, canConfig=host&&room.status!=='playing';
      const tuning=canConfig?`<div class="ns-online-fields"><label>Modus<select data-net-field="mode">${opts(modes.map(([a,b])=>[a,b] as const),room.mode)}</select></label><label>Teamgröße<select data-net-field="teams">${opts(teams,room.teams)}</select></label></div>${lobbyMapPicker('host',room.mode,room.map,this.preview)}`:'';
      const limit=Math.min(25,Math.ceil((room.maxPlayers??32)/room.teams));
      const teamOptions=[[0,'Automatisch'] as const,...Array.from({length:limit},(_,i)=>[i+1,`Team ${i+1}`] as const)];
      const teamSelect=room.teams>1&&me&&!me.spectating&&room.status!=='playing'?`<label class="ns-online-check">Dein Team<select data-net-field="memberteam">${opts(teamOptions,me.team)}</select></label>`:'';
      const memberRows=room.members.map(m=>`<li><div><b>${text(m.name)}${m.id===room.host?' · HOST':''}${m.id===this.id?' · DU':''}</b><small>${room.teams>1?'Team '+m.team+' · ':''}${!m.connected?'Getrennt':m.spectating?'Zuschauer':m.ready?'Bereit':'Nicht bereit'}</small></div></li>`).join('');
      const scores=this.result?.scores;
      const result=this.result?`<section class="ns-online-results"><h2>Ergebnis</h2><p>${this.result.winner===this.id?'Du hast gewonnen.':this.result.winner?'Gewinner: '+text(room.members.find(m=>m.id===this.result?.winner)?.name??this.result.winner):'Match beendet.'}</p>${Array.isArray(scores)?this.scoreTable(scores):''}</section>`:'';
      set('[data-net-lobby]',`<div class="ns-online-split"><div><h2>${text(room.name)}</h2><p>${room.private?'Privat':'Öffentlich'} · Code <strong>${text(room.code)}</strong> · ${text(this.maps[room.map])}</p></div><button data-net-act="copy">Code kopieren</button></div>${tuning}${teamSelect}<ul class="ns-online-list">${memberRows}</ul><div class="ns-online-controls">${room.status==='playing'&&this.match?'<button class="primary" data-net-act="enter">Match betreten</button>':''}${room.status!=='playing'&&me?`${me.spectating?'':`<button data-net-act="ready">${me.ready?'Nicht bereit':'Bereit'}</button>`}<button data-net-act="spectate">${me.spectating?'Mitspielen':'Zuschauen'}</button>${host?'<button class="primary" data-net-act="start">Match starten</button>':''}`:''}<button data-net-act="leave">Lobby verlassen</button></div>${result}`);
      set('[data-net-chat]',this.messages.slice(-12).map(m=>`<p><b>${text(m.name)}</b> ${text(m.text)}</p>`).join(''));
    } else set('[data-net-lobby]',this.connected?'<p>Erstelle eine Lobby oder tritt im Serverbrowser per Code bei.</p>':'<p>Verbinde dich zuerst unter Multiplayer.</p>');
  }

  private scoreTable(scores: Score[]) {
    return `<table class="ns-score"><thead><tr><th>Spieler</th><th>Kills</th><th>Punkte</th></tr></thead><tbody>${scores.map(s=>`<tr><td>${text(s.name??s.id)}</td><td>${text(s.kills??0)}</td><td>${text(s.score??0)}</td></tr>`).join('')}</tbody></table>`;
  }
  private async stats() {
    const root=this.ui;
    const output=root?.querySelector<HTMLElement>('[data-net-stats]');
    if(!output) return;
    try {
      const res = await fetch('/api/leaderboard',{signal:AbortSignal.timeout(6000)});
      if(!res.ok) throw Error();
      const raw: unknown = await res.json();
      const data=Array.isArray(raw)?raw:raw&&typeof raw==='object'?(raw as Record<string,unknown>).profiles??(raw as Record<string,unknown>).leaderboard??(raw as Record<string,unknown>).entries:[];
      output.innerHTML=Array.isArray(data)&&data.length?this.scoreTable(data as Score[]):'<p>Dieser Server hat noch keine Ranglisteneinträge.</p>';
    } catch { output.textContent='Rangliste derzeit nicht erreichbar.'; }
  }
}
