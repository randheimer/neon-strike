import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {startServer} from '../src/server/index';

const browser=Bun.argv[2];
if(!browser)throw new Error('Provide a Chromium/Brave browser executable.');
const dir=await mkdtemp(join(tmpdir(),'neon-viewmodel-'));
const app=startServer({hostname:'127.0.0.1',port:0,dbPath:':memory:',logLevel:'silent'});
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
 await rpc('Page.enable');
 await rpc('Page.addScriptToEvaluateOnNewDocument',{source:[
  "localStorage.setItem('ns-graphics-v6',JSON.stringify({backend:'webgpu',fpsLimit:30,shadows:false}));",
  "Object.defineProperty(Document.prototype,'pointerLockElement',{get(){return document.getElementById('world')}}); HTMLCanvasElement.prototype.requestPointerLock=()=>Promise.resolve();Document.prototype.exitPointerLock=()=>{};",
  "window.modelPasses=[]; const t=new WeakMap();",
  "if(window.GPUCommandEncoder){const q=GPUCommandEncoder.prototype.beginRenderPass;GPUCommandEncoder.prototype.beginRenderPass=function(d){const a=q.call(this,d);if(d.label==='first-person-viewmodel'){const x={indexed:0,boxes:0,at:performance.now()};t.set(a,x);window.modelPasses.push(x);if(window.modelPasses.length>250)window.modelPasses.shift();}return a;};",
  "const a=GPURenderPassEncoder.prototype.drawIndexed,b=GPURenderPassEncoder.prototype.draw;GPURenderPassEncoder.prototype.drawIndexed=function(...p){const d=t.get(this);if(d)d.indexed++;return a.apply(this,p);};GPURenderPassEncoder.prototype.draw=function(...p){const d=t.get(this);if(d)d.boxes+=p[1]??1;return b.apply(this,p);};}"
 ].join('\n')});
 await rpc('Page.navigate',{url:'http://127.0.0.1:'+app.server.port+'/'});
 await wait(async()=>await ev("!!document.querySelector('[data-home=play]')")||undefined);
 await ev("document.querySelector('[data-home=play]').click()");
 const renderer=await ev("document.querySelector('.rendererTag')?.textContent");
 if(renderer!=='WebGPU')throw Error('WebGPU was not selected: '+renderer);
 await ev("document.querySelector('[data-act=start]').click()");
 const idle=await wait(async()=>await ev("window.modelPasses.find(p=>p.indexed>=3&&p.boxes===0)")??undefined,22000);
 await ev("window.modelPasses.length=0;document.dispatchEvent(new MouseEvent('mousedown',{button:0,bubbles:true}));");
 const shot=await wait(async()=>await ev("window.modelPasses.find(p=>p.indexed>=3&&p.boxes>0)")??undefined,5000);
 await ev("document.dispatchEvent(new MouseEvent('mouseup',{button:0,bubbles:true}));document.dispatchEvent(new KeyboardEvent('keydown',{code:'Escape',key:'Escape',bubbles:true}));");
 await wait(async()=>await ev("!!document.querySelector('#pauseSettings')")||undefined);
 const prefs=await ev("document.querySelector('#pauseSettings summary').click(); const a=document.querySelector('#sense');a.value='1.8';a.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#pauseSettings [data-act=sound]').click();({label:document.querySelector('#senseValue').textContent,stored:JSON.parse(localStorage.getItem('ns-gameplay-v1:local')),resume:!!document.querySelector('[data-act=resume]')});");
 if(prefs.label!=='1,8×'||prefs.stored.sensitivity!==1.8||prefs.stored.sound!==false||!prefs.resume)throw Error(JSON.stringify(prefs));
 console.log(JSON.stringify({renderer,idle,shot,prefs}));
}finally{
 socket?.close();app.stop();child.kill();await child.exited;
 const target=resolve(dir);
 if(dirname(target).toLowerCase()===resolve(tmpdir()).toLowerCase()&&basename(target).startsWith('neon-viewmodel-'))await rm(target,{recursive:true,force:true,maxRetries:4,retryDelay:200}).catch(()=>{});
}