import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {startServer} from '../src/server/index';

const browser=Bun.argv[2];
if(!browser)throw new Error('Provide a Chromium/Brave browser executable.');
const dir=await mkdtemp(join(tmpdir(),'neon-viewmodel-'));
const gatewayPath=Bun.argv[3];
if(!gatewayPath)throw new Error('Provide the mounted portal gateway script path.');
const token='only-used-in-local-test';
const portal=Bun.serve({hostname:'127.0.0.1',port:0,fetch(req){
 const path=new URL(req.url).pathname;
 if(path==='/api/auth/session')return Response.json({account:{name:'Portal-Gast',status:'online',kind:'guest'}},{headers:{'Set-Cookie':'p=guest; Path=/; HttpOnly'}});
 const id=req.headers.get('cookie')?.match(/^p=(host|guest)$/)?.[1];
 if(path==='/api/internal/identity'&&id&&req.headers.get('authorization')==='Bearer '+token)return Response.json({id,name:id==='guest'?'Portal-Gast':'Portal-Host',kind:id==='guest'?'guest':'account'});
 return new Response(null,{status:404});
}});
process.env.PORTAL_ORIGIN='http://127.0.0.1:'+portal.port;
process.env.PORTAL_INTERNAL_TOKEN=token;
const reserved=Bun.serve({hostname:'127.0.0.1',port:0,fetch(){return new Response('');}});
const gatewayPort=reserved.port;
reserved.stop(true);
const publicOrigin='http://127.0.0.1:'+gatewayPort;
const app=startServer({hostname:'127.0.0.1',port:0,dbPath:':memory:',logLevel:'silent',allowedOrigins:[publicOrigin]});
const gateway=Bun.spawn(['bun',gatewayPath],{env:{...process.env,PORT:String(gatewayPort),PORTAL_PUBLIC_ORIGIN:publicOrigin,PORTAL_MOUNTS:JSON.stringify({'neon-strike':{port:app.server.port}})},stdout:'ignore',stderr:'inherit'});
const testHost=new (WebSocket as unknown as {new(url:string,opts:{headers:Record<string,string>}):WebSocket})('ws://127.0.0.1:'+app.server.port+'/ws',{headers:{cookie:'p=host'}});
const child=Bun.spawn([browser,'--headless=new','--remote-debugging-port=0','--no-first-run','--enable-unsafe-webgpu','--enable-dawn-features=allow_unsafe_apis','--user-data-dir='+dir,'about:blank'],{stdout:'ignore',stderr:'ignore'});
let socket:WebSocket|undefined;
try{
 async function wait<T>(probe:()=>Promise<T|undefined>,timeout=15000):Promise<T>{
  const end=Date.now()+timeout;
  do{try{const result=await probe();if(result!==undefined)return result;}catch{}await Bun.sleep(125);}while(Date.now()<end);
  throw Error('Timed out waiting for browser state');
 }
 const port=await wait(async()=>Number((await readFile(join(dir,'DevToolsActivePort'),'utf8')).split('\n')[0])||undefined);
 const target=await wait(async()=>(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json() as {type:string;webSocketDebuggerUrl:string}[]).find(x=>x.type==='page'));
 const ws=socket=new WebSocket(target.webSocketDebuggerUrl);
 await new Promise<void>((ok,err)=>{ws.onopen=()=>ok();ws.onerror=err;});
 const pending=new Map<number,{ok:(x:any)=>void;err:(x:any)=>void}>();let seq=0;
 ws.onmessage=e=>{const x=JSON.parse(String(e.data)),p=pending.get(x.id);if(p){pending.delete(x.id);if(x.error)p.err(Error(x.error.message));else p.ok(x.result);}};
 function rpc(method:string,params:Record<string,unknown>={}):Promise<any>{
  return new Promise((ok,err)=>{const id=++seq;pending.set(id,{ok,err});ws.send(JSON.stringify({id,method,params}));});
 }
 async function ev(expression:string){
  const r=await rpc('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
  return r.result.value;
 }
 const waitRoom=new Promise<string>((done,fail)=>{
   const timeout=setTimeout(()=>fail(Error('Host lobby unavailable')),3000);
   const hello=()=>testHost.send(JSON.stringify({type:'hello',name:'Ignored'}));
   testHost.onopen=hello;
   testHost.onmessage=e=>{const x=JSON.parse(String(e.data));if(x.type==='welcome')testHost.send(JSON.stringify({type:'create',name:'Portal-Prüflobby',map:0,mode:'timed',teams:1,private:false}));if(x.type==='lobby'){clearTimeout(timeout);done(x.room.code);}};
   if(testHost.readyState===1)hello();
 });
 const code=await waitRoom;
 await wait(async()=>{const x=await fetch(publicOrigin+'/api/auth/session');return x.ok?true:undefined;});
 await rpc('Page.enable');
 await rpc('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('ns-graphics-v6',JSON.stringify({backend:'software',fpsLimit:30,shadows:false}));"});
 await rpc('Page.navigate',{url:publicOrigin+'/neon-strike/'});
 await wait(async()=>await ev("!!document.querySelector('[data-home=online]')")||undefined);
 await ev("document.querySelector('[data-home=online]').click()");
 await wait(async()=>await ev("document.querySelector('[data-net-screen=rooms]')?.innerText.includes('Portal-Gast')")||undefined);
 if(await ev("!!document.querySelector('[data-net-connect] input[name=name]')"))throw Error('Unexpected game-name input');
 if(!await ev("window.gridGame.joinRoom("+JSON.stringify(code)+")"))throw Error('Portal adapter did not join');
 const lobby=await wait(async()=>{const x=await ev("document.querySelector('[data-net-lobby]')?.innerText");return typeof x==='string'&&x.includes('Portal-Gast')&&x.includes('Portal-Host')?x:undefined;});
 console.log(JSON.stringify({portalName:'Portal-Gast',manualNameRequired:false,lobby,room:code}));
}finally{
 testHost.close();socket?.close();app.stop();portal.stop(true);gateway.kill();await gateway.exited;child.kill();await child.exited;
 const target=resolve(dir);
 if(dirname(target).toLowerCase()===resolve(tmpdir()).toLowerCase()&&basename(target).startsWith('neon-viewmodel-'))await rm(target,{recursive:true,force:true,maxRetries:4,retryDelay:200}).catch(()=>{});
}