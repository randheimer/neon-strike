import {expect,test} from "bun:test";
import {makeCharacterRenderer} from "../src/client/character-mesh";
import {onlineActorHeight} from "../src/shared/character-hitbox";
import {readFile} from "node:fs/promises";
test("Rendered skeleton and collision height are aligned for every character",async()=>{
 const originalFetch=globalThis.fetch,g=globalThis as any;
 const oldUsage=g.GPUBufferUsage,oldStage=g.GPUShaderStage;
 g.GPUBufferUsage={VERTEX:1,INDEX:2,COPY_DST:4,UNIFORM:8};g.GPUShaderStage={VERTEX:1};
 let palette:Float32Array;
 const device={limits:{minUniformBufferOffsetAlignment:256},
 createBindGroupLayout:()=>({}),createBindGroup:()=>({}),createPipelineLayout:()=>({}),
 createBuffer:(v:any)=>({...v}),createRenderPipelineAsync:async()=>({}),
 queue:{writeBuffer:(buffer:any,offset:number,data:any)=>{buffer.data=new Float32Array(data);if(buffer.usage===12)palette=buffer.data;}}} as unknown as GPUDevice;
 globalThis.fetch=(async (url:string)=>new Response(await readFile(new URL("../public"+url,import.meta.url)))) as typeof fetch;
 try {
  const renderer=await makeCharacterRenderer(device,{} as GPUShaderModule,{} as GPUBindGroupLayout,{} as GPUBindGroupLayout,"bgra8unorm");
  const keys=Array.from({length:8},()=>({}));
  for(let tries=0;tries<100;tries++){
   renderer.reset();let count=0;
   for(let i=0;i<8;i++)if(renderer.actor(keys[i],i,0,0,0,0,onlineActorHeight(i===0?undefined:i-1),"Idle",0,0))count++;
   if(count===8)break;await Bun.sleep(20);
  }
  for(let i=0;i<8;i++){
   const height=onlineActorHeight(i===0?undefined:i-1);
   renderer.reset();expect(renderer.actor(keys[i],i,0,0,0,0,height,"Idle",0,0)).toBe(true);
   renderer.upload();
   let offset=0,vertex:Float32Array|undefined,drawn=0,min=Infinity,max=-Infinity;
   const pass={setPipeline(){},setBindGroup(_index:number,_group:any,offsets?:number[]){offset=(offsets?.[0]??0)/4;},setVertexBuffer(_index:number,b:any){vertex=b.data;},setIndexBuffer(){},drawIndexed(){
    if(drawn++!==0)return;
    for(let k=0;k<vertex!.length;k+=10){
     const x=vertex![k],y=vertex![k+1],z=vertex![k+2],joint=Math.floor(vertex![k+9]),m=offset+joint*16;
     const Y=palette[m+1]*x+palette[m+5]*y+palette[m+9]*z+palette[m+13];
     min=Math.min(min,Y);max=Math.max(max,Y);
    }
   }} as unknown as GPURenderPassEncoder;
   renderer.draw(pass,{} as GPUBindGroup);
   console.log("BOUND",i,min,max,"expected",height);
   expect(Math.abs(min)).toBeLessThan(.10);
   expect(Math.abs(max-height)).toBeLessThan(.12);
  }
 }finally{globalThis.fetch=originalFetch;g.GPUBufferUsage=oldUsage;g.GPUShaderStage=oldStage;}
},10000);
