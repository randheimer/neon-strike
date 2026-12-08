import {test,expect} from 'bun:test';
import {startServer} from '../src/server/index';

test('verified identity, guest cookie, reconnect, only public pre-match join via portal',async()=>{
 const token='local-test-secret';
 const portal=Bun.serve({hostname:'127.0.0.1',port:0,fetch(req){
   const path=new URL(req.url).pathname;
   if(path==='/api/auth/session')return Response.json({account:{name:'Gast',status:'online',kind:'guest'}},{headers:{'Set-Cookie':'p=guest; Path=/; HttpOnly'}});
   if(req.headers.get('authorization')!=='Bearer '+token||path!=='/api/internal/identity')return new Response(null,{status:401});
   const id=req.headers.get('cookie')?.match(/^p=(host|guest|another)$/)?.[1];
   return id?Response.json({id,name:'Verified '+id,kind:id==='host'?'account':'guest'}):new Response(null,{status:401});
 }});
 process.env.PORTAL_ORIGIN='http://127.0.0.1:'+portal.port;
 process.env.PORTAL_INTERNAL_TOKEN=token;
 const app=startServer({hostname:'127.0.0.1',port:0,dbPath:':memory:',maxPlayers:2,logLevel:'silent'});
 const base='http://127.0.0.1:'+app.server.port;
 const clients:WebSocket[]=[];
 async function connect(cookie:string){
   const BunSocket=WebSocket as unknown as {new(url:string,options:{headers:Record<string,string>}):WebSocket};
   const ws=new BunSocket(base.replace('http:','ws:')+'/ws',{headers:{cookie:'p='+cookie}});
   clients.push(ws);
   const messages:any[]=[];
   ws.onmessage=e=>{if(typeof e.data==='string')messages.push(JSON.parse(e.data));};
   await new Promise<void>((ok,fail)=>{ws.onopen=()=>ok();ws.onerror=()=>fail(new Error('Socket upgrade rejected'));});
   const get=async(type:string)=>{
      const end=Date.now()+1500;
      while(Date.now()<end){const i=messages.findIndex(x=>x.type===type);if(i!==-1)return messages.splice(i,1)[0];await Bun.sleep(8);}
      throw new Error('No message '+type+' '+JSON.stringify(messages));
   };
   const send=(data:unknown)=>ws.send(JSON.stringify(data));
   send({type:'hello', name:'Spoofed Name'});
   return {ws,get,send,welcome:await get('welcome')};
 }
 try {
   expect((await fetch(base+'/')).headers.get('set-cookie')).toContain('p=guest');
   expect((await fetch(base+'/api/portal/identity')).status).toBe(401);
   const browserIdentity=await fetch(base+'/api/portal/identity',{headers:{cookie:'p=guest'}});
   expect(browserIdentity.headers.get('cache-control')).toBe('no-store');
   expect(await browserIdentity.json()).toEqual({enabled:true,account:{name:'Verified guest',kind:'guest'},passwordRequired:false});
   await expect(connect('invalid')).rejects.toThrow('Socket upgrade rejected');
   const h=await connect('host'),g=await connect('guest'),a=await connect('another');
   expect(h.welcome.profile.name).toBe('Verified host');
   expect(h.welcome.token).toBeNull();
   h.send({type:'create',map:0,mode:'timed',teams:1,private:true});
   const hidden=(await h.get('lobby')).room.code;
   g.send({type:'portalJoin',code:hidden});
   expect((await g.get('portalJoinResult')).ok).toBe(false);
   h.send({type:'leave'});await h.get('left');
   h.send({type:'create',map:0,mode:'timed',teams:1,private:false});
   const code=(await h.get('lobby')).room.code;
   g.send({type:'portalJoin',code});
   expect((await g.get('portalJoinResult')).ok).toBe(true);
   a.send({type:'portalJoin',code});
   expect((await a.get('portalJoinResult')).ok).toBe(false);
   g.ws.close();
   const g2=await connect('guest');
   expect(g2.welcome.profile.id).toBe(g.welcome.profile.id);
   expect((await g2.get('lobby')).room.code).toBe(code);
 }finally{
   for(const c of clients)c.close();
   app.stop();portal.stop(true);
   delete process.env.PORTAL_ORIGIN;delete process.env.PORTAL_INTERNAL_TOKEN;
 }
});