export type GameplaySettings={sensitivity:number;sound:boolean};
export const defaultGameplay=Object.freeze({sensitivity:1,sound:true});
export function sensitivity(value:unknown){
  if(typeof value!=='number'||!Number.isFinite(value))return defaultGameplay.sensitivity;
  return Math.round(Math.max(.3,Math.min(2.5,value))*10)/10;
}
export function gameplaySettingsKey(verifiedProfileId?:string){
  return 'ns-gameplay-v1:'+ (verifiedProfileId&&/^[a-f0-9-]{36}$/i.test(verifiedProfileId)?'portal:'+verifiedProfileId:'local');
}
export function getGameplaySettings(store:Pick<Storage,'getItem'>,id?:string):GameplaySettings{
  try{
    const x=JSON.parse(store.getItem(gameplaySettingsKey(id))??'{}')??{};
    return {sensitivity:sensitivity(x.sensitivity),sound:typeof x.sound==='boolean'?x.sound:defaultGameplay.sound};
  }catch{return {...defaultGameplay};}
}
export function setGameplaySettings(store:Pick<Storage,'setItem'>,value:GameplaySettings,id?:string){
  try{store.setItem(gameplaySettingsKey(id),JSON.stringify({sensitivity:sensitivity(value.sensitivity),sound:value.sound}));}catch{}
}