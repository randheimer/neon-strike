/** Versioned, little-endian wire protocol. Reliable WebSocket ordering provides delta baseline ordering. */
export const VERSION = 1;
export const Buttons = {
  Forward: 1, Back: 2, Left: 4, Right: 8, Jump: 16, Fire: 32, Reload: 64,
  Sprint: 128, Aim: 256, Interact: 512, Pickaxe: 1024, Rotate: 2048,
  Edit: 4096, Drop: 8192, Dash: 16384,
} as const;
export type InputFrame = {seq: number; buttons: number; yaw: number; pitch: number; weapon: number; build: number; tick?: number};
export type Phase = 'ground'|'bus'|'fall'|'chute'|'dead';
export type NetEntity = {
  id:number; x:number; y:number; z:number; yaw:number; pitch:number; hp:number; armor:number; team:number;
  weapon:number; mag:number; reserve:number; score:number; kills:number; phase:Phase; bot:boolean;
  name?:string; reload?:number; unlocked?:number[]; unlockedMask?:number; vy?:number;
};
export type NetBuild = {id:number; x:number; y:number; z:number; kind:number; rotation:number; hp:number; edit?:number};
export type NetLoot = {id:number; x:number; y:number; z:number; weapon:number; rarity:number; used:boolean};
export type NetEvent = {type:'shot'|'hit'|'kill'|'build'|'destroy'|'loot'|'reload'|'match'; actor:number; target?:number; value?:number; x?:number; y?:number; z?:number};
export type Snapshot = {
  tick:number; ack:number; entities:NetEntity[]; builds:NetBuild[]; loot:NetLoot[];
  zone?:{x:number; z:number; radius:number}; bus?:{x:number; y:number; z:number};
  status:'playing'|'ended'; winner?:number; events:NetEvent[]; destroyed?:number[];
  alive?:number; total?:number; wave?:number; remaining?:number;
};
type Bytes = ArrayBuffer | ArrayBufferView<ArrayBufferLike>;
const asView = (bytes:Bytes) => ArrayBuffer.isView(bytes)
  ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new DataView(bytes);
const INPUT=0x11, SNAP=0x12, ABSENT=0xffffffff;
const PHASES:readonly Phase[]=['ground','bus','fall','chute','dead'];
const EVENTS:readonly NetEvent['type'][]=['shot','hit','kill','build','destroy','loot','reload','match'];
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', {fatal:true});
const boundedInt = (n:number, min:number, max:number) => Number.isInteger(n) && n>=min && n<=max;
export function isInputFrame(v:InputFrame):boolean {
  return boundedInt(v.seq,1,0xffffffff) && boundedInt(v.buttons,0,32767) &&
    Number.isFinite(v.yaw) && Math.abs(v.yaw) <= 64 &&
    Number.isFinite(v.pitch) && Math.abs(v.pitch) <= 1.571 &&
    boundedInt(v.weapon,-1,127) && boundedInt(v.build,-1,5) &&
    (v.tick===undefined || boundedInt(v.tick,0,0xfffffffe));
}
export function encodeInput(v:InputFrame):Uint8Array<ArrayBuffer> {
  if (!isInputFrame(v)) throw new Error('Ungültiger Eingabeframe');
  const b=new Uint8Array(22), d=new DataView(b.buffer);
  d.setUint8(0,INPUT); d.setUint8(1,VERSION); d.setUint32(2,v.seq,true);
  d.setUint16(6,v.buttons,true); d.setFloat32(8,v.yaw,true); d.setFloat32(12,v.pitch,true);
  d.setInt8(16,v.weapon); d.setInt8(17,v.build); d.setUint32(18,v.tick??ABSENT,true);
  return b;
}
export function decodeInput(bytes:Bytes):InputFrame|null {
  const d=asView(bytes);
  if(d.byteLength!==22 || d.getUint8(0)!==INPUT || d.getUint8(1)!==VERSION) return null;
  const tick=d.getUint32(18,true);
  const v:InputFrame={seq:d.getUint32(2,true),buttons:d.getUint16(6,true),yaw:d.getFloat32(8,true),
    pitch:d.getFloat32(12,true),weapon:d.getInt8(16),build:d.getInt8(17)};
  if(tick!==ABSENT) v.tick=tick;
  return isInputFrame(v)?v:null;
}
class Writer {
  private b=new Uint8Array(2048);
  private d=new DataView(this.b.buffer);
  n=0;
  private need(bytes:number) { if(this.n+bytes<=this.b.length)return; const next=new Uint8Array(Math.max(this.b.length*2,this.n+bytes)); next.set(this.b);this.b=next;this.d=new DataView(next.buffer); }
  u8(x:number) {this.need(1);this.d.setUint8(this.n,x);this.n+=1;}
  i8(x:number) {this.need(1);this.d.setInt8(this.n,x);this.n+=1;}
  u16(x:number) {this.need(2);this.d.setUint16(this.n,x,true);this.n+=2;}
  u32(x:number) {this.need(4);this.d.setUint32(this.n,x,true);this.n+=4;}
  f32(x:number) {this.need(4);this.d.setFloat32(this.n,x,true);this.n+=4;}
  str(x:string) {const s=enc.encode(x); if(s.length>255)throw new Error('Snapshot-Name zu lang');this.u8(s.length);this.need(s.length);this.b.set(s,this.n);this.n+=s.length;}
  done() {return this.b.slice(0,this.n);}
}
class Reader {
  n=0;
  constructor(readonly d:DataView){}
  u8(){const x=this.d.getUint8(this.n);this.n++;return x;}
  i8(){const x=this.d.getInt8(this.n);this.n++;return x;}
  u16(){const x=this.d.getUint16(this.n,true);this.n+=2;return x;}
  u32(){const x=this.d.getUint32(this.n,true);this.n+=4;return x;}
  f32(){const x=this.d.getFloat32(this.n,true);this.n+=4;if(!Number.isFinite(x))throw new Error('Ungültiger Snapshot-Wert');return x;}
  str(){const n=this.u8();if(this.n+n>this.d.byteLength)throw new Error('Snapshot zu kurz');const s=dec.decode(new Uint8Array(this.d.buffer,this.d.byteOffset+this.n,n));this.n+=n;return s;}
}
function entity(w:Writer,e:NetEntity) {
  w.u32(e.id);w.f32(e.x);w.f32(e.y);w.f32(e.z);w.f32(e.yaw);w.f32(e.pitch);
  w.f32(e.hp);w.f32(e.armor);w.u8(e.team);w.i8(e.weapon);w.u16(e.mag);w.u16(e.reserve);
  w.u32(e.score);w.u16(e.kills);w.u8(PHASES.indexOf(e.phase)|(e.bot?8:0));
  const mask=e.unlockedMask??e.unlocked?.reduce((a,n)=>(a|(1<<n))>>>0,0);
  w.u8((e.name?1:0)|(e.reload!==undefined?2:0)|(mask!==undefined?4:0)|(e.vy!==undefined?8:0));
  if(e.name)w.str(e.name); if(e.reload!==undefined)w.f32(e.reload); if(mask!==undefined)w.u32(mask); if(e.vy!==undefined)w.f32(e.vy);
}
function getEntity(r:Reader):NetEntity {
  const id=r.u32(),x=r.f32(),y=r.f32(),z=r.f32(),yaw=r.f32(),pitch=r.f32(),hp=r.f32(),armor=r.f32(),
    team=r.u8(),weapon=r.i8(),mag=r.u16(),reserve=r.u16(),score=r.u32(),kills=r.u16(),flags=r.u8(),more=r.u8();
  const phase=PHASES[flags&7]; if(!phase) throw new Error('Ungültige Spielerphase');
  const e:NetEntity={id,x,y,z,yaw,pitch,hp,armor,team,weapon,mag,reserve,score,kills,phase,bot:!!(flags&8)};
  if(more&1)e.name=r.str();if(more&2)e.reload=r.f32();if(more&4){const m=r.u32();e.unlockedMask=m;e.unlocked=Array.from({length:32},(_,i)=>i).filter(i=>((m>>>i)&1)!==0);}if(more&8)e.vy=r.f32();
  return e;
}
function build(w:Writer,e:NetBuild){w.u32(e.id);w.f32(e.x);w.f32(e.y);w.f32(e.z);w.u8(e.kind);w.u8(e.rotation);w.f32(e.hp);w.u8(e.edit??0);}
function getBuild(r:Reader):NetBuild{return {id:r.u32(),x:r.f32(),y:r.f32(),z:r.f32(),kind:r.u8(),rotation:r.u8(),hp:r.f32(),edit:r.u8()};}
function loot(w:Writer,e:NetLoot){w.u32(e.id);w.f32(e.x);w.f32(e.y);w.f32(e.z);w.i8(e.weapon);w.u8(e.rarity);w.u8(e.used?1:0);}
function getLoot(r:Reader):NetLoot{return {id:r.u32(),x:r.f32(),y:r.f32(),z:r.f32(),weapon:r.i8(),rarity:r.u8(),used:!!r.u8()};}
function equal<T extends {id:number}>(a:T,b:T):boolean {
  for(const k of Object.keys(a) as (keyof T)[]) {
    const x=a[k],y=b[k];
    if(x===y)continue;
    if(Array.isArray(x)&&Array.isArray(y)&&x.length===y.length&&x.every((v,i)=>v===y[i]))continue;
    return false;
  }
  for(const k of Object.keys(b) as (keyof T)[]) if(!(k in a)&&b[k]!==undefined)return false;
  return true;
}
function putList<T extends {id:number}>(w:Writer,current:T[],old:T[]|undefined,fn:(w:Writer,v:T)=>void) {
  const prev=new Map(old?.map(x=>[x.id,x]));
  const changed=current.filter(x=>{const before=prev.get(x.id);prev.delete(x.id);return !before||!equal(x,before);});
  w.u16(prev.size);for(const id of prev.keys())w.u32(id);
  w.u16(changed.length);for(const x of changed)fn(w,x);
}
function getList<T extends {id:number}>(r:Reader,old:T[]|undefined,fn:(r:Reader)=>T):T[] {
  const a=new Map(old?.map(x=>[x.id,x])), removed=r.u16();
  for(let i=0;i<removed;i++)a.delete(r.u32());
  const count=r.u16();for(let i=0;i<count;i++){const x=fn(r);a.set(x.id,x);}
  return [...a.values()];
}
export function encodeSnapshot(s:Snapshot, previous?:Snapshot):Uint8Array<ArrayBuffer> {
  const w=new Writer();
  w.u8(SNAP);w.u8(VERSION);w.u32(s.tick);w.u32(s.ack);w.u32(previous?.tick??ABSENT);
  const flags=(s.zone?1:0)|(s.bus?2:0)|(s.status==='ended'?4:0)|(s.winner!==undefined?8:0)|
    (s.alive!==undefined?16:0)|(s.total!==undefined?32:0)|(s.wave!==undefined?64:0)|(s.remaining!==undefined?128:0);
  w.u8(flags);
  if(s.zone){w.f32(s.zone.x);w.f32(s.zone.z);w.f32(s.zone.radius);}
  if(s.bus){w.f32(s.bus.x);w.f32(s.bus.y);w.f32(s.bus.z);}
  if(s.winner!==undefined)w.u32(s.winner);if(s.alive!==undefined)w.u16(s.alive);if(s.total!==undefined)w.u16(s.total);
  if(s.wave!==undefined)w.u16(s.wave);if(s.remaining!==undefined)w.f32(s.remaining);
  putList(w,s.entities,previous?.entities,entity); putList(w,s.builds,previous?.builds,build); putList(w,s.loot,previous?.loot,loot);
  const destroyed=s.destroyed??[], old=previous?.destroyed??[];
  const known=new Set(old); const removed=destroyed.filter(x=>!known.has(x));
  w.u16(removed.length);for(const id of removed)w.u32(id);
  w.u16(s.events.length);
  for(const e of s.events){
    w.u8(EVENTS.indexOf(e.type));w.u32(e.actor);
    const f=(e.target!==undefined?1:0)|(e.value!==undefined?2:0)|(e.x!==undefined?4:0)|(e.y!==undefined?8:0)|(e.z!==undefined?16:0);
    w.u8(f);if(e.target!==undefined)w.u32(e.target);if(e.value!==undefined)w.f32(e.value);
    if(e.x!==undefined)w.f32(e.x);if(e.y!==undefined)w.f32(e.y);if(e.z!==undefined)w.f32(e.z);
  }
  return w.done();
}
export function decodeSnapshot(bytes:Bytes, previous?:Snapshot):Snapshot {
  const r=new Reader(asView(bytes));
  if(r.u8()!==SNAP||r.u8()!==VERSION)throw new Error('Unbekannte Snapshot-Version');
  const tick=r.u32(),ack=r.u32(),base=r.u32(),flags=r.u8();
  if(base!==ABSENT && base!==previous?.tick)throw new Error('Snapshot-Basis fehlt');
  const prev=base===ABSENT?undefined:previous;
  const s:Snapshot={tick,ack,entities:[],builds:[],loot:[],events:[],status:flags&4?'ended':'playing'};
  if(flags&1)s.zone={x:r.f32(),z:r.f32(),radius:r.f32()};if(flags&2)s.bus={x:r.f32(),y:r.f32(),z:r.f32()};
  if(flags&8)s.winner=r.u32();if(flags&16)s.alive=r.u16();if(flags&32)s.total=r.u16();if(flags&64)s.wave=r.u16();
  if(flags&128)s.remaining=r.f32();
  s.entities=getList(r,prev?.entities,getEntity);s.builds=getList(r,prev?.builds,getBuild);s.loot=getList(r,prev?.loot,getLoot);
  const destroyed=[...(prev?.destroyed??[])], n=r.u16();
  for(let i=0;i<n;i++)destroyed.push(r.u32());
  if(destroyed.length)s.destroyed=destroyed;
  const events=r.u16();
  for(let i=0;i<events;i++){
    const type=EVENTS[r.u8()];if(!type)throw new Error('Unbekanntes Match-Ereignis');
    const e:NetEvent={type,actor:r.u32()}, f=r.u8();
    if(f&1)e.target=r.u32();if(f&2)e.value=r.f32();if(f&4)e.x=r.f32();if(f&8)e.y=r.f32();if(f&16)e.z=r.f32();
    s.events.push(e);
  }
  if(r.n!==r.d.byteLength)throw new Error('Snapshot enthält unerwartete Daten');
  return s;
}
