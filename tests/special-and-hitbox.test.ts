import {describe,expect,test} from "bun:test";
import {weapons,maps} from "../src/shared/catalog";
import {weaponVisuals} from "../src/client/weapon-visuals";
import {characterHit,characterRegions,onlineActorHeight} from "../src/shared/character-hitbox";
import {Buttons,encodeSnapshot,decodeSnapshot} from "../src/shared/protocol";
import {createMatch} from "../src/server/simulation";
describe("Character and equipment consistency",()=>{
  test("All 21 equipment IDs align with the visual assets",()=>{
    expect(weapons.length).toBe(21);
    expect(weaponVisuals.length).toBe(21);
    for(let i=0;i<21;i++)expect(weaponVisuals[i].id).toBe(i);
  });
  test("Normalized character regions follow each model height and rotation",()=>{
    for(let kind=-1;kind<=6;kind++){
      const h=onlineActorHeight(kind<0?undefined:kind);
      const regions=characterRegions(h,kind);
      for(const yaw of [0,Math.PI/2,Math.PI]){
        const x=2,z=3,dx=Math.sin(yaw),dz=Math.cos(yaw);
        const origin=[x+dx*3,h*.94,z+dz*3],dir=[-dx,0,-dz];
        const head=characterHit(origin,dir,x,0,z,yaw,h,kind,8);
        expect(Number.isFinite(head.distance)).toBe(true);expect(head.head).toBe(true);
        const body=characterHit([origin[0],h*.45,origin[2]],dir,x,0,z,yaw,h,kind,8);
        expect(Number.isFinite(body.distance)).toBe(true);expect(body.head).toBe(false);
        const miss=characterHit([origin[0],h*1.2,origin[2]],dir,x,0,z,yaw,h,kind,8);
        expect(miss.distance).toBe(Infinity);
        expect(regions[0].y+regions[0].h/2).toBeLessThan(h);
      }
    }
  });
  for(let id=15;id<21;id++)test(weapons[id].name+" selection, use and reload",()=>{
    const sim=createMatch({map:0,mode:"deathmatch",bots:0,maxPlayers:8,tickRate:30,seed:777});
    const p=sim.addPlayer(1,"Test")!;
    p.x=0;p.z=10;p.y=1.42;p.phase="ground";
    const w=weapons[id];let seq=1;
    const input=(buttons:number,weapon=-1)=>sim.input(1,{seq:seq++,buttons,yaw:0,pitch:0,weapon,build:-1});
    expect(input(0,id)).toBe(true);sim.step(1/30);
    expect(p.weapon).toBe(id);
    for(let n=0;n<8;n++)sim.step(1/30);
    expect(input(Buttons.Fire)).toBe(true);sim.step(1/30);
    expect(p.mag).toBe(w.max-1);
    expect(sim.events.some(e=>e.type==="shot"&&e.value===id)).toBe(true);
    expect(input(Buttons.Reload)).toBe(true);sim.step(1/30);
    expect(p.reload).toBeGreaterThan(0);
    input(0);
    for(let i=0;i<Math.ceil(w.reload*30)+3;i++)sim.step(1/30);
    expect(p.mag).toBe(w.max);
    const snap=decodeSnapshot(encodeSnapshot(sim.snapshot(1)));
    expect(snap.entities[0].weapon).toBe(id);
    expect(snap.entities[0].unlocked).toContain(id);
  });
  test("BR-special selection requires a server-authorized pickup",()=>{
    const map=maps.findIndex(m=>m.royale);
    const sim=createMatch({map,mode:"royale",bots:0,maxPlayers:8,tickRate:30,seed:42});
    const p=sim.addPlayer(1,"Test")!;
    expect(p.unlocked).not.toContain(15);
  });
});
