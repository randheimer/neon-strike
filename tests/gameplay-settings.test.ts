import {test,expect} from 'bun:test';
import {getGameplaySettings,gameplaySettingsKey,setGameplaySettings,sensitivity} from '../src/client/gameplay-settings';
test('validates sensitivity and defaults for broken storage',()=>{
 expect(sensitivity(-5)).toBe(.3);
 expect(sensitivity(4)).toBe(2.5);
 expect(sensitivity(1.37)).toBe(1.4);
 expect(sensitivity('2')).toBe(1);
 expect(getGameplaySettings({getItem:()=>'{broken'})).toEqual({sensitivity:1,sound:true});
});
test('isolates verified profiles from each other and the local fallback',()=>{
 const values=new Map<string,string>();
 const store={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v);}};
 const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
 setGameplaySettings(store,{sensitivity:1.9,sound:false},a);
 setGameplaySettings(store,{sensitivity:.5,sound:true},b);
 setGameplaySettings(store,{sensitivity:1.3,sound:false});
 expect(getGameplaySettings(store,a)).toEqual({sensitivity:1.9,sound:false});
 expect(getGameplaySettings(store,b)).toEqual({sensitivity:.5,sound:true});
 expect(getGameplaySettings(store)).toEqual({sensitivity:1.3,sound:false});
 expect(gameplaySettingsKey('../invalid')).toBe(gameplaySettingsKey());
});