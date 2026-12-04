import { resolve } from 'node:path';
import { maps } from '../shared/catalog';

export const GAME_MODES = ['timed','elimination','gun','royale'] as const;
export type GameMode = typeof GAME_MODES[number];
export type ServerConfig = {
  hostname:string; port:number; name:string; maxPlayers:number; tickRate:number; snapshotRate:number;
  password:string; adminToken:string; modes:readonly GameMode[];
  mapRotation:readonly number[]; dbPath:string; staticDir:string; allowedOrigins:readonly string[];
  logLevel:'info'|'warn'|'silent'; reconnectSeconds:number;
};
const integer=(s:string|undefined,d:number,min:number,max:number)=>s&&/^\d+$/.test(s)?Math.min(max,Math.max(min,Number(s))):d;
export function isMode(x:unknown):x is GameMode {
  return typeof x==='string' && (GAME_MODES as readonly string[]).includes(x);
}
const list=(s:string|undefined) => (s??'').split(',').map(x=>x.trim()).filter(Boolean);
export function getConfig(options:Partial<ServerConfig>={}):ServerConfig {
  const e=process.env;
  const modes=list(e.MODES).filter(isMode);
  const mapRotation=list(e.MAP_ROTATION).filter(x=>/^\d+$/.test(x)).map(Number).filter(x=>x<maps.length);
  const tickRate=integer(e.TICK_RATE,30,10,120);
  const db=e.DATABASE_PATH||resolve('data','neon-strike.sqlite');
  const cfg:ServerConfig={
    hostname:e.HOST||'127.0.0.1', port:integer(e.PORT,3000,0,65535), name:(e.SERVER_NAME||'Neon Strike Arena').slice(0,60),
    maxPlayers:integer(e.MAX_PLAYERS,24,1,128), tickRate, snapshotRate:integer(e.SNAPSHOT_RATE,15,1,tickRate),
    password:e.SERVER_PASSWORD||'', adminToken:e.ADMIN_TOKEN||'', modes:modes.length?modes:GAME_MODES,
    mapRotation:mapRotation.length?mapRotation:maps.map((_,i)=>i), dbPath:db, staticDir:e.STATIC_DIR||resolve('dist'),
    allowedOrigins:list(e.ALLOWED_ORIGINS), logLevel:e.LOG_LEVEL==='silent'?'silent':e.LOG_LEVEL==='warn'?'warn':'info',
    reconnectSeconds:integer(e.RECONNECT_SECONDS,45,5,600), ...options,
  };
  if(!Number.isInteger(cfg.tickRate)||cfg.tickRate<10||cfg.tickRate>120)throw new Error('TICK_RATE muss 10–120 sein.');
  if(!Number.isInteger(cfg.snapshotRate)||cfg.snapshotRate<1)throw new Error('SNAPSHOT_RATE muss positiv sein.');
  cfg.snapshotRate=Math.min(cfg.snapshotRate,cfg.tickRate);
  if(!cfg.modes.length||!cfg.mapRotation.length)throw new Error('Mindestens eine Map und ein Modus müssen verfügbar sein.');
  return cfg;
}
