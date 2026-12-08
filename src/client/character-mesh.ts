// Native WebGPU skeletal mesh renderer for the Blender-exported game characters.
import { weaponVisuals, visualPalette } from "./weapon-visuals";
type V = number[];
type Matrix = Float32Array;
type Clip = { duration: number; channels: { node: number; path: string; times: V; values: V; size: number; step: boolean }[] };
type Node = { name?: string; children?: number[]; translation?: V; rotation?: V; scale?: V; matrix?: V };
type TRS = { t: V; r: V; s: V };
type Model = { mesh: Mesh; nodes: Node[]; parents: number[]; joints: number[]; inverse: V; clips: Map<string, Clip>; socket: number; height: number; minY: number };
type Mesh = { vertex: GPUBuffer; index: GPUBuffer; count: number };
type Draw = { mesh: Mesh; slot: number };
type PoseState = { clip: string; time: number; previous: TRS[] | null; lastPose: TRS[]; blend: number };
const assets = ["01-Player","02-Scout","03-Heavy","04-Ranger","05-Runner","06-Sentinel","07-Omega","08-Omega-Guard"];
const MAX_ACTORS = 24, BONES = 32, STRIDE = BONES * 64;
const ident = (): Matrix => new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
function mul(a: ArrayLike<number>, b: ArrayLike<number>): Matrix {
  const o = new Float32Array(16);
  for(let c=0;c<4;c++) for(let r=0;r<4;r++)
    o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];
  return o;
}
function trs(t: V, q: V, s: V): Matrix {
  const [x,y,z,w]=q, xx=x*x, yy=y*y, zz=z*z;
  return new Float32Array([
    (1-2*(yy+zz))*s[0],2*(x*y+z*w)*s[0],2*(x*z-y*w)*s[0],0,
    2*(x*y-z*w)*s[1],(1-2*(xx+zz))*s[1],2*(y*z+x*w)*s[1],0,
    2*(x*z+y*w)*s[2],2*(y*z-x*w)*s[2],(1-2*(xx+yy))*s[2],0,
    t[0],t[1],t[2],1]);
}
const lerp=(a: V,b: V,u: number)=>a.map((v,i)=>v+(b[i]-v)*u);
function quat(a: V,b: V,u: number): V {
  const sign=a.reduce((n,x,i)=>n+x*b[i],0)<0?-1:1;
  const v=a.map((x,i)=>x+(b[i]*sign-x)*u), n=Math.hypot(...v)||1;
  return v.map(x=>x/n);
}
function base(n: Node): TRS {return {t:n.translation??[0,0,0],r:n.rotation??[0,0,0,1],s:n.scale??[1,1,1]};}
function sample(model: Model,name: string,time: number): TRS[] {
  const p=model.nodes.map(base), clip=model.clips.get(name)??model.clips.get("Idle");
  if(!clip)return p;
  const looping=["Idle","Walk","Run","Aim_Hold","Aim_Walk","Shoot"].includes(name);
  const t=looping?time%Math.max(clip.duration,1e-5):Math.min(time,clip.duration);
  for(const c of clip.channels){
    let lo=0, hi=c.times.length-1;
    if(t>=c.times[hi])lo=hi;
    while(hi-lo>1){const mid=(hi+lo)>>1;if(c.times[mid]<=t)lo=mid;else hi=mid;}
    const u=hi===lo||c.step?0:Math.max(0,Math.min(1,(t-c.times[lo])/(c.times[hi]-c.times[lo]||1)));
    const a=c.values.slice(lo*c.size,(lo+1)*c.size), b=c.values.slice(hi*c.size,(hi+1)*c.size);
    const n=p[c.node];
    if(c.path==="rotation")n.r=quat(a,b,u);
    else if(c.path==="translation")n.t=lerp(a,b,u);
    else if(c.path==="scale")n.s=lerp(a,b,u);
  }
  return p;
}
function upload(device: GPUDevice, v: Float32Array<ArrayBuffer>, i: Uint32Array<ArrayBuffer>): Mesh {
  const vertex=device.createBuffer({size:v.byteLength,usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST});
  const index=device.createBuffer({size:i.byteLength,usage:GPUBufferUsage.INDEX|GPUBufferUsage.COPY_DST});
  device.queue.writeBuffer(vertex,0,v);device.queue.writeBuffer(index,0,i);
  return {vertex,index,count:i.length};
}
async function readGLB(url:string){
  const res=await fetch(url);
  if(!res.ok)throw Error("Asset "+url+" "+res.status);
  const buf=await res.arrayBuffer(), view=new DataView(buf);
  if(view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2)throw Error("Invalid GLB");
  const size=view.getUint32(12,true), j=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,20,size)));
  const bin=28+size;
  if(view.getUint32(24+size,true)!==0x004e4942)throw Error("No GLB BIN");
  function accessor(id:number):V{
    const a=j.accessors[id], b=j.bufferViews[a.bufferView], n=({SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16} as Record<string,number>)[a.type];
    const bytes=({5120:1,5121:1,5122:2,5123:2,5125:4,5126:4} as Record<number,number>)[a.componentType];
    if(!n||!bytes||a.sparse)throw Error("Unsupported character accessor");
    const start=bin+(b.byteOffset??0)+(a.byteOffset??0),stride=b.byteStride??n*bytes, out:number[]=[];
    for(let k=0;k<a.count;k++)for(let d=0;d<n;d++){
      const at=start+k*stride+d*bytes;
      let v=a.componentType===5126?view.getFloat32(at,true):a.componentType===5125?view.getUint32(at,true):a.componentType===5123?view.getUint16(at,true):a.componentType===5122?view.getInt16(at,true):a.componentType===5121?view.getUint8(at):view.getInt8(at);
      if(a.normalized)v=a.componentType===5121?v/255:a.componentType===5123?v/65535:a.componentType===5120?Math.max(-1,v/127):Math.max(-1,v/32767);
      out.push(v);
    }return out;
  }
  return {j,accessor};
}
async function load(device:GPUDevice,name:string):Promise<Model>{
  const {j,accessor}=await readGLB("/assets/characters/"+name+".glb");
  const vertices:number[]=[], indices:number[]=[];
  let minY=Infinity,maxY=-Infinity;
  for(const p of j.meshes[0].primitives){
    const a=p.attributes, pos=accessor(a.POSITION), normal=accessor(a.NORMAL), joints=accessor(a.JOINTS_0), weights=accessor(a.WEIGHTS_0), color=j.materials[p.material].pbrMetallicRoughness.baseColorFactor;
    for(let i=1;i<pos.length;i+=3){minY=Math.min(minY,pos[i]);maxY=Math.max(maxY,pos[i]);}
    const offset=vertices.length/10;
    const accent=String(j.materials[p.material].name).includes("team accent")?.5:0;
    for(let k=0;k<pos.length/3;k++){
      let m=0;for(let n=1;n<4;n++)if(weights[k*4+n]>weights[k*4+m])m=n;
      // These Blender assets are rigid-weighted armor pieces (one bone per vertex).
      if(weights[k*4+m]<.999)throw Error("Expected rigid-weighted character mesh");
      vertices.push(...pos.slice(k*3,k*3+3),...normal.slice(k*3,k*3+3),...color.slice(0,3),joints[k*4+m]+accent);
    }
    for(const ix of accessor(p.indices))indices.push(offset+ix);
  }
  const nodes:Node[]=j.nodes,parents=nodes.map(()=>-1);
  nodes.forEach((n,i)=>n.children?.forEach(c=>parents[c]=i));
  const skin=j.skins[0],clips=new Map<string,Clip>();
  if(skin.joints.length>BONES)throw Error("Character joint limit");
  for(const anim of j.animations){
    const channels=anim.channels.map((c:any)=>{
      const s=anim.samplers[c.sampler],times=accessor(s.input);
      if(s.interpolation&&s.interpolation!=="LINEAR"&&s.interpolation!=="STEP")throw Error("Unsupported animation interpolation");
      return {node:c.target.node,path:c.target.path,times,values:accessor(s.output),size:c.target.path==="rotation"?4:3,step:s.interpolation==="STEP"};
    });
    clips.set(anim.name,{channels,duration:Math.max(...channels.map((c:any)=>c.times[c.times.length-1]))});
  }
  const socket=nodes.findIndex(n=>n.name==="weapon_socket");
  return {mesh:upload(device,new Float32Array(vertices),new Uint32Array(indices)),nodes,parents,joints:skin.joints,inverse:accessor(skin.inverseBindMatrices),clips,socket,height:maxY-minY,minY};
}
async function loadStaticMesh(device:GPUDevice,url:string):Promise<Mesh>{
  const {j,accessor}=await readGLB(url);
  const vertices:number[]=[], indices:number[]=[];
  const point=(m:Matrix,p:V,w:number)=>[
    m[0]*p[0]+m[4]*p[1]+m[8]*p[2]+m[12]*w,
    m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13]*w,
    m[2]*p[0]+m[6]*p[1]+m[10]*p[2]+m[14]*w];
  function visit(i:number,parent:Matrix){
    const n=j.nodes[i],p=base(n),m=mul(parent,n.matrix?new Float32Array(n.matrix):trs(p.t,p.r,p.s));
    if(n.mesh!==undefined)for(const prim of j.meshes[n.mesh].primitives){
      const a=prim.attributes, pos=accessor(a.POSITION), normal=accessor(a.NORMAL),color=j.materials[prim.material].pbrMetallicRoughness.baseColorFactor;
      const offset=vertices.length/10;
      for(let k=0;k<pos.length;k+=3){
        const q=point(m,pos.slice(k,k+3),1),v=point(m,normal.slice(k,k+3),0);
        const l=Math.hypot(...v)||1;
        vertices.push(-q[2],q[1],-q[0],-v[2]/l,v[1]/l,-v[0]/l,...color.slice(0,3),0);
      }
      const ix=accessor(prim.indices);
      for(let k=0;k<ix.length;k+=3)indices.push(offset+ix[k],offset+ix[k+2],offset+ix[k+1]);
    }
    for(const c of n.children??[])visit(c,m);
  }
  for(const n of j.scenes[j.scene??0].nodes)visit(n,ident());
  if(!indices.length)throw Error("Empty weapon mesh");
  return upload(device,new Float32Array(vertices),new Uint32Array(indices));
}
function loadWeapon(device:GPUDevice,index:number){return loadStaticMesh(device,"/assets/weapons/"+String(index).padStart(2,"0")+".glb");}
function viewTransform(x:number,y:number,z:number,pitch:number,roll:number){
  const a=pitch/2,b=roll/2;
  return trs([x,y,z],[Math.sin(a)*Math.cos(b),Math.sin(a)*Math.sin(b),Math.cos(a)*Math.sin(b),Math.cos(a)*Math.cos(b)],[.84,.84,.84]);
}
function propMesh(device:GPUDevice,index:number):Mesh{
  const v=weaponVisuals[index]??weaponVisuals[0], verts:number[]=[], ix:number[]=[];
  // Cosmetic game prop, generated from the existing visual profiles.
  const sides=[[[1,0,0],[1,2,6,5]],[[-1,0,0],[0,4,7,3]],[[0,1,0],[3,7,6,2]],[[0,-1,0],[0,1,5,4]],[[0,0,1],[4,5,6,7]],[[0,0,-1],[0,3,2,1]]] as const;
  for(const [x,y,z,w,h,d,m] of v.parts){
    const pts=[[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]];
    for(const [n,face] of sides){
      const o=verts.length/10;
      for(const k of face){const p=pts[k];verts.push(x+p[0]*w/2,y+p[1]*h/2,z+p[2]*d/2,...n,...visualPalette[m],0);}
      ix.push(o,o+1,o+2,o,o+2,o+3);
    }
  }return upload(device,new Float32Array(verts),new Uint32Array(ix));
}
export const characterWGSL=`
struct JointPose { m:array<mat4x4<f32>,32> };
@group(1) @binding(0) var<uniform> pose:JointPose;
struct ActorIn { @location(0) pos:vec3<f32>, @location(1) normal:vec3<f32>, @location(2) color:vec3<f32>, @location(3) joint:f32 };
@vertex fn actorVertex(i:ActorIn)->Out {
  let m=pose.m[u32(i.joint)];
  var o:Out;o.world=(m*vec4<f32>(i.pos,1)).xyz;
  o.n=normalize((m*vec4<f32>(i.normal,0)).xyz);
  o.pos=gpuClip(cam.vp*vec4<f32>(o.world,1));let team=pose.m[31][0];o.col=vec4<f32>(select(i.color,team.xyz,fract(i.joint)>.25 && team.w>.5),0);o.grid=0;return o;
}
@vertex fn actorShadow(i:ActorIn)->@builtin(position) vec4<f32> {
  return gpuClip(cam.lightVP*pose.m[u32(i.joint)]*vec4<f32>(i.pos,1));
}
`;
export async function makeCharacterRenderer(device:GPUDevice, module:GPUShaderModule, cameraLayout:GPUBindGroupLayout, shadowLayout:GPUBindGroupLayout, format:GPUTextureFormat){
  const align=device.limits.minUniformBufferOffsetAlignment, stride=Math.ceil(STRIDE/align)*align;
  const poseLayout=device.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.VERTEX,buffer:{type:"uniform",hasDynamicOffset:true,minBindingSize:STRIDE}}]});
  const poseBuffer=device.createBuffer({size:(MAX_ACTORS*2+3)*stride,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
  const group=device.createBindGroup({layout:poseLayout,entries:[{binding:0,resource:{buffer:poseBuffer,size:STRIDE}}]});
  const buffers:GPUVertexBufferLayout[]=[{arrayStride:40,attributes:[{shaderLocation:0,offset:0,format:"float32x3"},{shaderLocation:1,offset:12,format:"float32x3"},{shaderLocation:2,offset:24,format:"float32x3"},{shaderLocation:3,offset:36,format:"float32"}]}];
  const pipeline=await device.createRenderPipelineAsync({
    layout:device.createPipelineLayout({bindGroupLayouts:[cameraLayout,poseLayout]}),vertex:{module,entryPoint:"actorVertex",buffers},fragment:{module,entryPoint:"fragment",targets:[{format}]},primitive:{topology:"triangle-list",cullMode:"none"},depthStencil:{format:"depth24plus",depthWriteEnabled:true,depthCompare:"less"}});
  const shadow=await device.createRenderPipelineAsync({
    layout:device.createPipelineLayout({bindGroupLayouts:[shadowLayout,poseLayout]}),vertex:{module,entryPoint:"actorShadow",buffers},primitive:{topology:"triangle-list",cullMode:"none"},depthStencil:{format:"depth32float",depthWriteEnabled:true,depthCompare:"less",depthBias:2,depthBiasSlopeScale:2}});
  const models=new Map<string,Model>(), props=new Map<number,Mesh>(), states=new WeakMap<object,PoseState>();
  const pending:Draw[]=[], viewModels:Draw[]=[];let count=0;
  const data=new Float32Array((MAX_ACTORS*2+3)*stride/4);
  // Individual asset failures never prevent the original procedural fallback.
  for(const name of assets)void load(device,name).then(m=>models.set(name,m)).catch(e=>console.warn("Character fallback",name,e));
  const actualProps=new Map<number,Mesh>();
  let rightArm:Mesh|undefined,leftArm:Mesh|undefined;
  void loadStaticMesh(device,"/assets/characters/view-right.glb").then(m=>rightArm=m).catch(e=>console.warn("Right viewmodel fallback",e));
  void loadStaticMesh(device,"/assets/characters/view-left.glb").then(m=>leftArm=m).catch(e=>console.warn("Left viewmodel fallback",e));
  for(let i=0;i<weaponVisuals.length;i++)void loadWeapon(device,i).then(m=>actualProps.set(i,m)).catch(e=>console.warn("Weapon fallback",i,e));
  function submit(mesh:Mesh, matrices:Matrix[], firstPerson=false, tint?:V){
    const slot=count++;const start=slot*stride/4;
    for(let i=0;i<matrices.length;i++)data.set(matrices[i],start+i*16);
    data.set(tint?[...tint.slice(0,3),1]:[0,0,0,0],start+31*16);
    (firstPerson?viewModels:pending).push({mesh,slot});
  }
  return {
    reset(){pending.length=0;viewModels.length=0;count=0;},
    weapon(index:number,x:number,y:number,z:number,pitch=0,roll=0):boolean{
      const mesh=actualProps.get(index);
      if(!mesh||count>=MAX_ACTORS*2+3)return false;
      submit(mesh,[viewTransform(x,y,z,pitch,roll)],true);
      return true;
    },
    arms(x:number,y:number,z:number,pitch:number,roll:number,support:number,reload:number,sidearm:boolean):boolean{
      if(!rightArm||!leftArm||count+2>MAX_ACTORS*2+3)return false;
      const view=viewTransform(x,y,z,pitch,roll);
      const hand=(dx:number,dy:number,dz:number,angle=0)=>trs([dx,dy,dz],[0,0,Math.sin(angle/2),Math.cos(angle/2)],[1,1,1]);
      submit(rightArm,[mul(view,hand(.09,-.16,.19))],true);
      submit(leftArm,[mul(view,hand(sidearm?-.065:-.09-reload*.10,-.12-reload*.14,support+reload*.20,-reload*.38))],true);
      return true;
    },
    actor(key:object, kind:number, x:number,y:number,z:number,yaw:number,height:number,clip:string,dt:number,weapon:number,tint?:V):boolean{
      const model=models.get(assets[kind]);if(!model||count+2>MAX_ACTORS*2)return false;
      let state=states.get(key);
      if(!state){state={clip,time:0,previous:null,lastPose:sample(model,clip,0),blend:1};states.set(key,state);}
      if(state.clip!==clip){state.previous=state.lastPose;state.clip=clip;state.time=0;state.blend=0;}
      state.time+=Math.max(0,Math.min(.1,dt));state.blend=Math.min(1,state.blend+dt*8);
      let local=sample(model,clip,state.time);
      if(state.previous&&state.blend<1)local=local.map((p,i)=>{const a=state!.previous![i];return {t:lerp(a.t,p.t,state!.blend),r:quat(a.r,p.r,state!.blend),s:lerp(a.s,p.s,state!.blend)};});
      else state.previous=null;
      state.lastPose=local;
      const scale=height/Math.max(.1,model.height);
      const world=trs([x,y-model.minY*scale,z],[0,Math.sin(yaw/2),0,Math.cos(yaw/2)],[scale,scale,scale]);
      const globals:Matrix[]=[];
      const calc=(i:number):Matrix=>{
        if(globals[i])return globals[i];
        const p=local[i],n=model.nodes[i];
        // Preserve the exported armature scale so its inverse bind matrices cancel correctly.
        const m=n.matrix?new Float32Array(n.matrix):trs(p.t,p.r,p.s);
        return globals[i]=mul(model.parents[i]<0?world:calc(model.parents[i]),m);
      };
      submit(model.mesh,model.joints.map((j,i)=>mul(calc(j),model.inverse.slice(i*16,i*16+16))),false,tint);
      if(model.socket>=0){
        let prop=actualProps.get(weapon)??props.get(weapon);if(!prop){prop=propMesh(device,weapon);props.set(weapon,prop);}
        const grip=trs([0,0,0],[Math.SQRT1_2,0,0,Math.SQRT1_2],[.62,.62,.62]);
        const offset=trs([0,.12,-.14],[0,0,0,1],[1,1,1]);
        submit(prop,[mul(calc(model.socket),mul(grip,offset))]);
      }
      return true;
    },
    hasViewModels(){return viewModels.length>0;},
    upload(){if(count)device.queue.writeBuffer(poseBuffer,0,data.subarray(0,count*stride/4));},
    draw(pass:GPURenderPassEncoder,camera:GPUBindGroup,isShadow=false,firstPerson=false){
      const draws=firstPerson?viewModels:pending;
      if(!draws.length)return;
      pass.setPipeline(isShadow?shadow:pipeline);pass.setBindGroup(0,camera);
      for(const d of draws){pass.setBindGroup(1,group,[d.slot*stride]);pass.setVertexBuffer(0,d.mesh.vertex);pass.setIndexBuffer(d.mesh.index,"uint32");pass.drawIndexed(d.mesh.count);}
    }
  };
}
