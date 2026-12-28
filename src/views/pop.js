// A light Warhol touch on the home page through January (Vivian, 28 Dec): Dana's "Andy Warhol",
// the song David Bowie wrote for her, around his birthday (8 Jan) and anniversary (10 Jan).
// Dates and photo live in content/site.json "pop"; nothing shows outside them.
import { html } from './html.js';

export function popNow(ctx) {
  const p = ctx.content.site.pop;
  if (!p || !p.from || !p.to) return null;
  const today = ctx.today();
  return today >= p.from && today <= p.to ? p : null;
}

const TINTS = ['a', 'b', 'c', 'd'];

export function popSection(ctx, p) {
  if (!p) return '';
  const a = p.artist ? ctx.content.artistBy.get(p.artist) : null;
  const name = a ? a.name : 'Dana Gillespie';
  return html`<section class="pop-band" aria-labelledby="pop-title">
  <div class="wrap pop-grid">
    <div class="pop-prints" aria-hidden="true">${TINTS.map((t) => html`<span class="pop-print pop-${t}"><i style="background-image:url('${p.photo}')"></i></span>`)}</div>
    <div class="pop-copy">
      <div class="label">January at TAM</div>
      <h2 id="pop-title" class="pop-title">Andy Warhol</h2>
      <p class="lede">The song David Bowie wrote for ${name}. This month we play it for his birthday on 8 January, and to remember him on 10 January.</p>
      <div class="ctas"><button type="button" class="btn hot" data-play-song>Play the song</button>${a ? html`<a class="btn ghost" href="/artists/${a.slug}">Meet ${name}</a>` : ''}</div>
    </div>
  </div>
</section>`;
}
