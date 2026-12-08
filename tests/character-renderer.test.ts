import { expect,test } from "bun:test";
import { makeCharacterRenderer } from "../src/client/character-mesh";
import { readFile } from "node:fs/promises";
test("runtime GLB loader and animation palettes for every character and weapon",async()=>{
  const originalFetch=globalThis.fetch;
  const g=globalThis as any;
  const oldUsage=g.GPUBufferUsage,oldStage=g.GPUShaderStage;
  g.GPUBufferUsage={VERTEX:1,INDEX:2,COPY_DST:4,UNIFORM:8};
  g.GPUShaderStage={VERTEX:1};
  let latest:Float32Array|undefined;
  const device={
    limits:{minUniformBufferOffsetAlignment:256},
    createBindGroupLayout:()=>({}),createBindGroup:()=>({}),createPipelineLayout:()=>({}),
    createBuffer:(v:any)=>v,createRenderPipelineAsync:async()=>({}),
    queue:{writeBuffer:(buffer:any,offset:number,data:any)=>{
      if(buffer.usage===12)latest=new Float32Array(data);
    }}
  } as unknown as GPUDevice;
  globalThis.fetch=(async (url:string)=>{
    const b=await readFile(new URL("../public"+url,import.meta.url));
    return new Response(b);
  }) as typeof fetch;
  try{
    const r=await makeCharacterRenderer(device,{} as GPUShaderModule,{} as GPUBindGroupLayout,{} as GPUBindGroupLayout,"bgra8unorm");
    const keys=Array.from({length:8},()=>({}));
    let actors=0,props=0;
    for(let i=0;i<100;i++){
      r.reset();actors=0;props=0;
      for(let j=0;j<8;j++)if(r.actor(keys[j],j,j*2,0,0,0,1,"Idle",.01,0))actors++;
      for(let j=0;j<15;j++)if(r.weapon(j,0,0,0))props++;
      if(actors===8&&props===15)break;
      await Bun.sleep(20);
    }
    expect(actors).toBe(8);expect(props).toBe(15);
    const key={};
    r.reset();expect(r.actor(key,0,0,0,0,0,1,"Walk",.05,0)).toBe(true);r.upload();
    const before=latest!.slice();
    expect(before.every(Number.isFinite)).toBe(true);
    r.reset();expect(r.actor(key,0,0,0,0,0,1,"Walk",.1,0)).toBe(true);r.upload();
    expect(latest!.every(Number.isFinite)).toBe(true);
    expect(latest!.some((x,i)=>Math.abs(x-before[i])>1e-4)).toBe(true);
    r.reset();for(let i=0;i<8;i++)expect(r.actor(keys[i],i,i*2,0,0,.4,1,"Shoot",.05,i)).toBe(true);
    r.upload();expect(latest!.every(Number.isFinite)).toBe(true);
  }finally{globalThis.fetch=originalFetch;g.GPUBufferUsage=oldUsage;g.GPUShaderStage=oldStage;}
},10000);
