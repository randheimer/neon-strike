import { maps, type Arena } from '../shared/catalog';
import { mapArt } from './map-gallery';

const escape = (x:string) => x.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]??c));
export type MapPreview = (map: Arena) => string;
export const lobbyMaps = (mode:string) => maps.flatMap((m,id)=>!!m.royale===(mode==='royale')?[id]:[]);
const format = (m:Arena) => m.royale?'Battle Royale':m.size>56?'Arena · XL':'Arena · Standard';
function picture(m:Arena,preview:MapPreview) {
  const art=mapArt(m);
  return art?`<img src="${art}" alt="" loading="lazy" decoding="async">`:preview(m);
}
export function mapSelection(id:number,preview:MapPreview) {
  const m=maps[id]; if(!m)return '';
  return `<span class="ns-map-visual" aria-hidden="true">${picture(m,preview)}</span><span class="ns-map-copy"><small>KARTE · ${format(m)}</small><strong>${escape(m.name)}</strong><span>${escape(m.subtitle)}</span></span><span class="ns-map-chevron" aria-hidden="true">⌄</span>`;
}
export function lobbyMapPicker(kind:'create'|'host',mode:string,selected:number,preview:MapPreview) {
  const choices=lobbyMaps(mode), id=choices.includes(selected)?selected:choices[0];
  return `${kind==='create'?`<input type="hidden" name="map" value="${id??''}">`:''}<details class="ns-map-picker" data-map-picker="${kind}">
    <summary aria-label="Karte auswählen: ${escape(maps[id??-1]?.name??'Keine Karte')}">${id===undefined?'Keine passende Karte':mapSelection(id,preview)}</summary>
    <div class="ns-map-panel"><div class="ns-map-panel-head"><strong>Karte auswählen</strong><small>${choices.length} ${choices.length===1?'Karte':'Karten'}</small></div>
    <div class="ns-map-grid" aria-label="Verfügbare Karten">${choices.map(i=>{
      const m=maps[i]!;
      return `<button type="button" class="ns-map-option" data-lobby-map="${i}" aria-pressed="${i===id}"><span class="ns-map-thumb" aria-hidden="true">${picture(m,preview)}</span><span class="ns-map-option-label"><b>${escape(m.name)}</b><small>${format(m)} · ${m.size.toLocaleString('de-DE')} m</small></span></button>`;
    }).join('')}</div></div></details>`;
}
