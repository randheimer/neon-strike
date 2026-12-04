import { maps, weapons } from "../shared/catalog";

const arrow =
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M5 12h13m-5-5 5 5-5 5"/></svg>';
const diagonal =
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M6 18 18 6M8 6h10v10"/></svg>';

export function landing() {
  return `<main class="landing" aria-labelledby="landing-title">
    <section class="landing-stage">
      <figure class="landing-scene">
        <img src="/assets/matrix-overlook.jpg" width="1550" height="860" alt="Dreidimensionale Spielansicht der Karte Matrix mit gelben Rampen und einem Roboter" fetchpriority="high">
        <figcaption><span class="landing-pin" aria-hidden="true"></span><span>IM SPIEL<strong>Matrix</strong></span></figcaption>
      </figure>
      <div class="landing-copy">
        <p class="landing-kicker">NEON STRIKE ARENA <span> / </span> 3D-SHOOTER</p>
        <h1 id="landing-title">Rein in<br>die Arena<span>.</span></h1>
        <p class="landing-deck">Kurze Runden, enge Arenen oder Battle Royale auf Frontier Island. Solo gegen Bots oder online mit Freunden.</p>
        <div class="landing-actions">
          <button type="button" class="landing-primary" data-home="play">Solo spielen ${arrow}</button>
          <button type="button" class="landing-secondary" data-home="online">Multiplayer ${diagonal}</button>
        </div>
      </div>
      <span class="landing-corner" aria-hidden="true"></span>
    </section>
    <div class="landing-rail" aria-label="Spielinhalte">
      <button type="button" data-home="maps"><strong>${maps.length}</strong><span>Karten<small>Von Matrix bis Frontier Island</small></span>${diagonal}</button>
      <button type="button" data-home="weapons"><strong>${weapons.length}</strong><span>Waffen<small>Zum Waffenarsenal</small></span>${diagonal}</button>
      <button type="button" data-quick="royale" data-quick-play><strong>100</strong><span>Battle Royale<small>Mit Bots auffüllbar</small></span>${diagonal}</button>
    </div>
  </main>`;
}
