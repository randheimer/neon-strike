import { Database } from 'bun:sqlite';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const COOKIE = '__Host-grid_games';
const SESSION_SECONDS = 12 * 60 * 60;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const validCredential = /^[0-9a-f]{32}:[0-9a-f]{64}$/;
function open(path: string) {
  const db = new Database(path, { strict: true });
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  db.exec(`CREATE TABLE IF NOT EXISTS access_credential (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS access_sessions (token_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS access_sessions_expiry ON access_sessions (expires);`);
  return db;
}

export function createAccessGate(path: string) {
  const db = open(path);
  const credential = db.query<{value: string}, []>('SELECT value FROM access_credential WHERE id=1').get()?.value;
  if (!credential || !validCredential.test(credential)) {
    db.close();
    throw new Error('Games access credential not provisioned');
  }
  const [saltHex, digestHex] = credential.split(':');
  const salt = Buffer.from(saltHex!, 'hex'), digest = Buffer.from(digestHex!, 'hex');
  const get = db.query<{expires: number}, [string]>('SELECT expires FROM access_sessions WHERE token_hash=?');
  const save = db.query('INSERT INTO access_sessions (token_hash,expires) VALUES (?,?)');
  const purge = db.query('DELETE FROM access_sessions WHERE expires<=?');
  let attemptStart = 0, attempts = 0, cleanupAt = 0;
  const responseHeaders = {'Cache-Control':'private, no-store', 'Referrer-Policy':'same-origin'};
  const redirect = (to: string, cookie?: string) => new Response(null, {status:303,headers:{...responseHeaders, Location:to, ...(cookie?{'Set-Cookie':cookie}:{})}});
  const denied = (status: number, message: string, extra?: Record<string,string>) =>
    new Response(message, {status, headers:{...responseHeaders, 'Content-Type':'text/plain; charset=utf-8',...extra}});
  const page = (status=200, error=false, next='') => new Response(`<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Grid Games · Zugang</title><style>
  *{box-sizing:border-box}body{margin:0;min-height:100svh;display:grid;place-items:center;padding:1.5rem;background:radial-gradient(ellipse at 75% 15%,#182b4b,#0a0e17 64%);color:#eaf1ff;font:1rem system-ui}main{width:min(100%,410px);padding:2rem;border:1px solid #2e4569;border-radius:20px;background:#111a2b}small{color:#7ac8ff;letter-spacing:.18em;font-weight:700}h1{margin:.65rem 0}p,label{color:#afbed3}label{display:block;margin:1.3rem 0 .45rem}input,button{width:100%;padding:.85rem;border-radius:9px;font:inherit}input{background:#090f1d;color:white;border:1px solid #466185}button{margin-top:1rem;background:#7ac8ff;color:#081327;border:0;font-weight:750;cursor:pointer}.error{color:#ffb5ad}</style>
  <main><small>GRID GAMES</small><h1>Privater Zugang</h1><p>Gib das Passwort ein, um Grid Games zu öffnen.</p>
  ${error?'<p class="error" role="alert">Das Passwort stimmt nicht.</p>':''}
  <form method="post" action="/login${next?'?next='+next:''}"><label for="password">Passwort</label><input id="password" name="password" type="password" autocomplete="current-password" maxlength="128" required autofocus><button type="submit">Einloggen</button></form></main></html>`,{status,headers:{
    ...responseHeaders,'Content-Type':'text/html; charset=utf-8',
    'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
  }});
  return {
    close:()=>db.close(),
    async check(req: Request, url: URL): Promise<Response | null> {
      const now = Math.floor(Date.now()/1000);
      if (now >= cleanupAt) {purge.run(now); cleanupAt=now+300;}
      const token = (req.headers.get('cookie')??'').match(/(?:^|;\s*)__Host-grid_games=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1];
      const active = token ? (get.get(hash(token))?.expires??0)>now : false;
      const requested = url.searchParams.get('next');
      const next = requested==='play'||requested==='millionaer'?requested:'';
      const destination = next==='play'?'/play':next==='millionaer'?'/wer-wird-millionaer/':'/';
      if (url.pathname==='/login') {
        if(req.method==='GET'||req.method==='HEAD')return active?redirect(destination):page(200,false,next);
        if(req.method!=='POST')return denied(405,'Methode nicht erlaubt',{Allow:'GET, HEAD, POST'});
        const site = 'https://ga.grid-software.fun';
        const origin = req.headers.get('origin');
        const fetchSite = req.headers.get('sec-fetch-site');
        let referrerIsSame = false;
        try {referrerIsSame = new URL(req.headers.get('referer')??'').origin===site;} catch {}
        const originHidden = !origin || origin==='null';
        const samePage = fetchSite!=='cross-site' &&
          (origin===site || (originHidden && (fetchSite==='same-origin' || referrerIsSame)));
        if(!samePage)return denied(403,'Anmeldung nur über Grid Games.');
        if(active)return redirect(destination);
        const type = (req.headers.get('content-type')??'').split(';',1)[0]?.trim();
        if(type!=='application/x-www-form-urlencoded')return denied(415,'Ungültiges Anfrageformat.');
        const bytes=Number(req.headers.get('content-length'));
        if(!Number.isSafeInteger(bytes)||bytes<1||bytes>1024)return denied(413,'Ungültige Anfragelänge.');
        if(now-attemptStart>=60){attemptStart=now;attempts=0;}
        if(++attempts>30)return denied(429,'Zu viele Anmeldeversuche.',{'Retry-After':String(60-(now-attemptStart))});
        const entered=new URLSearchParams(await req.text()).get('password')??'';
        if(!entered||entered.length>128||!timingSafeEqual(scryptSync(entered,salt,32),digest))return page(401,true,next);
        const session=randomBytes(32).toString('base64url');
        save.run(hash(session),now+SESSION_SECONDS);
        return redirect(destination,`${COOKIE}=${session}; Path=/; Max-Age=${SESSION_SECONDS}; Secure; HttpOnly; SameSite=Strict`);
      }
      if(active)return null;
      if((req.method==='GET'||req.method==='HEAD')&&(url.pathname==='/'||url.pathname==='/play'))return redirect(url.pathname==='/play'?'/login?next=play':'/login');
      return denied(401,'Anmeldung erforderlich.');
    }
  };
}

if(import.meta.main) {
  const [path]=process.argv.slice(2);
  if (!path) throw new Error('Expected access database path');
  const db=open(path);
  try {
    const credential=(await Bun.stdin.text()).trim();
    if(credential) {
      if(!validCredential.test(credential))throw new Error('Invalid bootstrap credential format');
      db.query('INSERT OR IGNORE INTO access_credential (id,value) VALUES (1,?)').run(credential);
    }
    const stored=db.query<{value:string}, []>('SELECT value FROM access_credential WHERE id=1').get()?.value;
    if(!stored||!validCredential.test(stored))throw new Error('Missing persistent Games access credential');
  } finally {db.close();}
}
