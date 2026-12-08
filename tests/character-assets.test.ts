import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { weaponVisuals } from "../src/client/weapon-visuals";
const names=["01-Player","02-Scout","03-Heavy","04-Ranger","05-Runner","06-Sentinel","07-Omega","08-Omega-Guard"];
const clips=["Idle","Walk","Run","Aim_In","Aim_Hold","Aim_Out","Aim_Walk","Shoot","Reload","Jump","Hit","Death"];
function glb(path:string){
  const b=readFileSync(new URL("../public/assets/"+path,import.meta.url));
  expect(b.readUInt32LE(0)).toBe(0x46546c67);
  expect(b.readUInt32LE(4)).toBe(2);
  expect(b.readUInt32LE(8)).toBe(b.length);
  const size=b.readUInt32LE(12);
  expect(b.readUInt32LE(16)).toBe(0x4e4f534a);
  expect(b.readUInt32LE(24+size)).toBe(0x004e4942);
  const j=JSON.parse(b.toString("utf8",20,20+size));
  return {j,b,bin:28+size};
}
describe("Blender game assets",()=>{
  for(const name of names)test(name+" skin, animation and rigid weights",()=>{
    const {j,b,bin}=glb("characters/"+name+".glb");
    expect(j.skins).toHaveLength(1);
    expect(j.skins[0].joints).toHaveLength(21);
    expect(j.nodes.some((n:any)=>n.name==="weapon_socket")).toBe(true);
    expect(j.animations.map((a:any)=>a.name).sort()).toEqual([...clips].sort());
    for(const primitive of j.meshes[0].primitives){
      const a=j.accessors[primitive.attributes.WEIGHTS_0], bv=j.bufferViews[a.bufferView];
      expect(a.componentType).toBe(5126);expect(a.type).toBe("VEC4");
      for(let i=0;i<a.count;i++){
        const start=bin+(bv.byteOffset??0)+(a.byteOffset??0)+i*(bv.byteStride??16);
        const w=[0,1,2,3].map(k=>b.readFloatLE(start+k*4));
        if(Math.max(...w)<.999)throw Error("Non-rigid vertex: "+name);
      }
    }
  });
  for(const v of weaponVisuals)test(v.name+" exported mesh",()=>{
    const {j}=glb("weapons/"+String(v.id).padStart(2,"0")+".glb");
    expect(j.meshes.length).toBeGreaterThan(0);
    expect(j.meshes.every((m:any)=>m.primitives.every((p:any)=>Number.isInteger(p.attributes.POSITION)&&Number.isInteger(p.attributes.NORMAL)&&Number.isInteger(p.indices)))).toBe(true);
  });
});
