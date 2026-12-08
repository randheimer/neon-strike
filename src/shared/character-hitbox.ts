// Game-space hit regions, shared by offline rendering and the authoritative server.
// Held cosmetic meshes do not participate in damage or movement collisions.
export type Vec3=readonly number[];
export const PLAYER_HEIGHT=1.48;
export const BOT_SCALES=[1,1.35,1,.82,1.12,1.65,1.08] as const;
export function onlineActorHeight(botType?:number):number {
  return PLAYER_HEIGHT*(botType===undefined?1:BOT_SCALES[botType]??1);
}
export function characterRegions(height:number,kind:number=-1){
  const heavy=kind===1||kind===4||kind===5||kind===6;
  return [
    {head:false,y:.43*height,w:(heavy?.50:.44)*height,h:.84*height,d:.46*height,z:.045*height},
    {head:true,y:.91*height,w:.24*height,h:.20*height,d:.24*height,z:0},
  ];
}
export function characterHit(o:Vec3,d:Vec3,x:number,feet:number,z:number,yaw:number,height:number,kind:number,limit:number) {
  const co=Math.cos(yaw),si=Math.sin(yaw),dx=o[0]-x,dz=o[2]-z;
  const local=[co*dx-si*dz,o[1]-feet,si*dx+co*dz];
  const dir=[co*d[0]-si*d[2],d[1],si*d[0]+co*d[2]];
  let distance=Infinity,head=false;
  for(const r of characterRegions(height,kind)){
    const c=[0,r.y,r.z],half=[r.w/2,r.h/2,r.d/2];let lo=0,hi=Math.min(limit,distance);
    for(let i=0;i<3;i++){
      const a=c[i]-half[i],b=c[i]+half[i];
      if(Math.abs(dir[i])<1e-8){if(local[i]<a||local[i]>b){lo=Infinity;break;}continue;}
      const t0=(a-local[i])/dir[i],t1=(b-local[i])/dir[i];
      lo=Math.max(lo,Math.min(t0,t1));hi=Math.min(hi,Math.max(t0,t1));
      if(lo>hi){lo=Infinity;break;}
    }
    if(lo<=hi&&(lo<distance||(lo===distance&&r.head))){distance=lo;head=r.head;}
  }
  return {distance,head};
}
