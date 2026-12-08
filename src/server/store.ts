import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

export type Profile={id:string; name:string; matches:number; wins:number; kills:number; score:number};
export function tokenDigest(value:string):string {return createHash('sha256').update(value).digest('hex');}
export function secureEqual(a:string,b:string):boolean {
  return timingSafeEqual(Buffer.from(tokenDigest(a),'hex'),Buffer.from(tokenDigest(b),'hex'));
}
export class PlayerStore {
  readonly db:Database;
  constructor(path:string) {
    if(path!==':memory:')mkdirSync(dirname(path),{recursive:true});
    this.db=new Database(path,{create:true,strict:true});
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=2000;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, matches INTEGER NOT NULL DEFAULT 0,
        wins INTEGER NOT NULL DEFAULT 0, kills INTEGER NOT NULL DEFAULT 0, score INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        digest TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS portal_profiles (
        subject TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS profile_leaderboard ON profiles(score DESC, wins DESC);
    `);
  }
  profile(id:string):Profile|null {
    return this.db.query<Profile,[string]>('SELECT id,name,matches,wins,kills,score FROM profiles WHERE id=?').get(id);
  }
  resume(token:string):Profile|null {
    return this.db.query<Profile,[string]>(`SELECT p.id,p.name,p.matches,p.wins,p.kills,p.score
      FROM sessions s JOIN profiles p ON p.id=s.profile_id WHERE s.digest=?`).get(tokenDigest(token));
  }
  create(name:string):{profile:Profile; token:string} {
    const id=randomUUID(),token=randomBytes(32).toString('base64url');
    this.db.transaction(()=>{
      this.db.query('INSERT INTO profiles(id,name,created_at) VALUES(?,?,?)').run(id,name,Date.now());
      this.db.query('INSERT INTO sessions(digest,profile_id) VALUES(?,?)').run(tokenDigest(token),id);
    })();
    return {profile:{id,name,matches:0,wins:0,kills:0,score:0},token};
  }
  portalProfile(subject:string,name:string):Profile {
    return this.db.transaction(()=>{
      const mapped=this.db.query<{profile_id:string},[string]>('SELECT profile_id FROM portal_profiles WHERE subject=?').get(subject);
      if(mapped)return this.update(mapped.profile_id,name)!;
      const id=randomUUID();
      this.db.query('INSERT INTO profiles(id,name,created_at) VALUES(?,?,?)').run(id,name,Date.now());
      this.db.query('INSERT INTO portal_profiles(subject,profile_id) VALUES(?,?)').run(subject,id);
      return this.profile(id)!;
    })();
  }
  update(id:string,name:string):Profile|null {
    this.db.query('UPDATE profiles SET name=? WHERE id=?').run(name,id);
    return this.profile(id);
  }
  leaderboard(limit=50):Profile[] {
    return this.db.query<Profile,[number]>('SELECT id,name,matches,wins,kills,score FROM profiles ORDER BY score DESC, wins DESC, kills DESC, name ASC, id ASC LIMIT ?').all(limit);
  }
  record(rows:readonly {id:string; won:boolean; kills:number; score:number}[]) {
    const q=this.db.query('UPDATE profiles SET matches=matches+1,wins=wins+?,kills=kills+?,score=score+? WHERE id=?');
    this.db.transaction(()=>{for(const r of rows)q.run(r.won?1:0,Math.max(0,Math.floor(r.kills)),Math.max(0,Math.floor(r.score)),r.id);})();
  }
  close(){this.db.exec('PRAGMA wal_checkpoint(PASSIVE)');this.db.close();}
}
