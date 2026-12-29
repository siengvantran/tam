// The TAM Stage's pages (src/domain/stage.js): /stage to discover acts,
// /stage/apply, each act's microverse at /stage/:slug, the artist's own
// dashboard at /stage/me, and the A&R board at /stage/manage.

import { html, raw, jsonData } from './html.js';
import { html as respond } from '../lib/http.js';
import { layout } from './layout.js';
import { STAGES, PATHWAYS, PLEDGE_WEIGHT } from '../domain/stage.js';
import { VIBE_MARKS } from '../domain/showcases.js';
import { embedHtml, musicOf, musicEmbedHtml } from '../lib/media-posts.js';
import { raw as rawHtml } from './html.js';
import { dateParts } from '../lib/content.js';

// "From the audience": what the crowd sent the act at their Showcase Night, on the big screen (Vivian, 25 Nov)
function audienceSection(v) {
  const p = dateParts(v.audience.date);
  return html`<section class="st-aud" id="audience"><h2 class="st-h">From the audience</h2>
  <p class="small muted">Sent by the crowd at ${v.act}’s Showcase Night at TAM, ${p.weekday} ${p.day} ${p.month}, and shown live on the big screen.</p>
  ${v.audience.photos.length ? html`<div class="st-aud-photos">${v.audience.photos.map((x) => html`<figure><img src="${x.src}" alt="A photo from the audience" loading="lazy"></figure>`)}</div>` : ''}
  ${v.audience.notes.length ? html`<div class="aw-grid st-aud-notes">${v.audience.notes.map((x) => html`<figure class="aw-note"><blockquote>${x.message}</blockquote><figcaption>${x.name}</figcaption></figure>`)}</div>` : ''}
</section>`;
}

const OPEN_NIGHTS = ['TAM Open Mic', 'The Original Singers Club', 'The Great British Blues Jam', 'Junior Open Mic / JOM'];

// The microverse: the act at the centre, six planets on their orbits, the
// ones reached lit up, the next one with its progress arc, and a star for
// every fan boost (up to 80).
export function microverse(v, { size = 560, label = true } = {}) {
  const c = 300, R = (i) => 62 + i * 40;
  const angle = (i) => (-90 + i * 52) * Math.PI / 180;
  const pos = (i) => [c + R(i) * Math.cos(angle(i)), c + R(i) * Math.sin(angle(i))];
  const next = v.stage + 1;
  const pct = Math.round((v.progress ?? 0) * 100);
  let seed = [...v.slug].reduce((t, ch) => (t * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const stars = Array.from({ length: Math.min(80, v.boosts) }, () => { const a = rnd() * Math.PI * 2, r = 40 + rnd() * 250; return [c + r * Math.cos(a), c + r * Math.sin(a), 0.8 + rnd() * 1.8]; });
  const arc = (i, f) => { const r = R(i), a0 = angle(i) - Math.PI / 2, a1 = a0 + Math.PI * 2 * Math.min(0.999, f); const [x0, y0] = [c + r * Math.cos(a0), c + r * Math.sin(a0)], [x1, y1] = [c + r * Math.cos(a1), c + r * Math.sin(a1)]; return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 ${f > 0.5 ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`; };
  return html`<figure class="mv" style="--mv-size:${size}px">
  <svg viewBox="0 0 600 600" role="img" aria-label="${v.act}’s microverse: ${STAGES[v.stage].name} reached${STAGES[next] ? `, ${pct}% of the way to ${STAGES[next].name}` : ', a festival act'}.">
    <defs><radialGradient id="mv-core-${v.slug}"><stop offset="0" stop-color="var(--v-1)"/><stop offset="1" stop-color="var(--v-2)" stop-opacity="0"/></radialGradient>
    <clipPath id="mv-face-${v.slug}"><circle cx="${c}" cy="${c}" r="34"/></clipPath></defs>
    <g class="mv-stars">${raw(stars.map(([x, y, r]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}"/>`).join(''))}</g>
    ${STAGES.map((s, i) => html`<circle class="mv-orbit ${i <= v.stage ? 'on' : ''}" cx="${c}" cy="${c}" r="${R(i)}"/>`)}
    ${STAGES[next] ? html`<path class="mv-arc" d="${arc(next, Math.max(0.02, v.progress ?? 0))}"/>` : ''}
    <circle cx="${c}" cy="${c}" r="58" fill="url(#mv-core-${v.slug})" class="mv-core"/>
    ${v.photo ? html`<image href="${v.photo}" x="${c - 34}" y="${c - 34}" width="68" height="68" clip-path="url(#mv-face-${v.slug})" preserveAspectRatio="xMidYMid slice"/>` : html`<circle cx="${c}" cy="${c}" r="34" class="mv-me"/>`}
    <g class="mv-planets">${STAGES.map((s, i) => { const [x, y] = pos(i); const st = i < v.stage ? 'done' : i === v.stage ? 'here' : i === next ? 'next' : 'far'; return html`<g class="mv-planet ${st}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i === 5 ? 15 : 11}"/>${label ? html`<text x="${x.toFixed(1)}" y="${(y + (i === 5 ? 32 : 27)).toFixed(1)}">${s.name}</text>` : ''}</g>`; })}</g>
  </svg></figure>`;
}

const page = (ctx, o) => layout(ctx, { ambient: 'stars', scripts: ['/js/stage.js', '/js/stage-card.js'], ...o });

export function card(v) {
  return html`<a class="st-card vibe-${v.vibe}" href="${v.href}">
    <div class="st-pic">${v.photo ? html`<img src="${v.photo}" alt="" loading="lazy" width="320" height="320">` : html`<span>${(VIBE_MARKS[v.vibe] || ['', '★'])[1]}</span>`}</div>
    <div class="st-card-body"><span class="st-planet">${STAGES[v.stage].name}</span><h3>${v.act}</h3><p>${v.plays || ''}</p>
    <div class="st-bar" aria-hidden="true"><i style="width:${Math.round(v.progress * 100)}%"></i></div>
    <small>✦ ${v.boosts} boost${v.boosts === 1 ? '' : 's'}${STAGES[v.stage + 1] ? ` · ${Math.round(v.progress * 100)}% to ${STAGES[v.stage + 1].name}` : ''}</small></div></a>`;
}

const pathList = () => html`<ol class="st-path">${STAGES.map((s, i) => html`<li><b>${i + 1}</b><div><strong>${s.name}</strong><span>${s.blurb}</span></div></li>`)}</ol>`;

// The pledge form: a fan says they'll come to see the act live (and how many of them).
function pledgeBox(v) {
  return html`<div class="st-pledge" id="pledge">${v.fan ? html`<h2>Pledge to see ${v.act} at TAM</h2>
    <p class="small">A pledge is a promise to buy a ticket when ${v.act} plays their own show at TAM. <b>${v.fan.target} confirmed pledges</b> and TAM makes them an offer. We email you a link to confirm: only confirmed pledges count.</p>` : v.festival ? html`<h2>Give ${v.act} their own headline show at TAM</h2>
    <p class="small">Pledge to come to ${v.act}’s own headline night at TAM. Enough pledges and we’ll book it, and we’ll email you first when tickets go on sale.</p>` : html`<h2>Want to see ${v.act} live at TAM?</h2>
    <p class="small">Pledge to come. A pledge tells TAM you’ll buy a ticket when ${v.act} plays: enough pledges and we book the night, and we’ll email you first when tickets are on sale. It isn’t a payment.</p>`}
    <form data-pledge="${v.slug}" novalidate><label class="field"><span>Your first name</span><input name="name" maxlength="40" autocomplete="given-name"></label>
      <label class="field"><span>Email</span><input name="email" type="email" maxlength="200" required autocomplete="email"></label>
      <label class="field"><span>How many of you?</span><select name="n">${[1, 2, 3, 4, 5, 6, 8, 10].map((n) => html`<option>${n}</option>`)}</select></label>
      <label class="check small"><input type="checkbox" name="consent" required> Email me when ${v.act} plays at TAM. <a href="/privacy#stage">Privacy</a></label>
      <button class="btn hot" type="submit">${v.fan ? 'Pledge to buy a ticket' : v.festival ? 'Pledge for the headline show' : 'Pledge'}</button><p class="err" role="status" aria-live="polite"></p></form>
    <p class="st-pledged"><b data-pledged>${v.pledged}</b> pledged so far</p>
    ${v.christmas ? html`<p class="small muted">🎄 Including <b>${v.christmas}</b> pledged on their JOM page to see them at <a href="/the-best-christmas-ever">The Best Christmas Ever</a>.</p>` : ''}</div>`;
}
// a fan-started page: who started it, the target, and the founder's reward
function fanFeature(v) {
  const f = v.fan, pct = Math.min(100, Math.round((v.pledged / f.target) * 100));
  return html`<div class="st-fan">
    <p class="st-fan-tag">💜 Started by ${f.by}, a fan · not run by ${v.act}${f.claimed ? '' : ''}</p>
    ${f.why ? html`<blockquote class="st-fan-why">“${f.why}”<cite>${f.by}</cite></blockquote>` : ''}
    <div class="st-target" role="img" aria-label="${v.pledged} of ${f.target} pledges"><i style="width:${pct}%"></i></div>
    <p class="st-target-n"><b>${v.pledged}</b> of <b>${f.target}</b> confirmed pledges ${f.offer === 'accepted' ? html`· <b>${v.act} said yes: they’re playing TAM!</b>` : f.offer === 'offered' ? html`· TAM has made ${v.act} an offer` : v.pledged >= f.target ? html`· target reached: TAM is making ${v.act} an offer` : html`to get ${v.act} an offer to play TAM`}</p>
    ${f.instagram ? html`<p class="small"><a href="https://www.instagram.com/${f.instagram}/" target="_blank" rel="noopener">@${f.instagram} on Instagram ↗</a></p>` : ''}
  </div>`;
}
// a festival act's December show, the first thing on their page
function gigFeature(v) {
  const g = v.gig;
  return html`<a class="st-gig" href="${g.href}"><span class="st-gig-date"><b>${g.day}</b>${g.month.slice(0, 3)}</span>
    <span class="st-gig-text"><span class="label">Playing TAM${g.festival ? ` · ${g.festival}` : ''}</span><strong>${g.title}</strong><span>${g.weekday} ${g.day} ${g.month}${g.doors ? ` · doors ${g.doors}` : ''} · Elephant &amp; Castle</span></span>
    <span class="btn hot small">Get tickets →</span></a>`;
}
// An act's links with friendly names (Spotify, Instagram…), not bare hostnames (Vivian, 29 Dec)
const LINK_NAMES = [[/(^|\.)spotify\.com$/, 'Spotify'], [/(^|\.)music\.apple\.com$/, 'Apple Music'], [/(^|\.)bandcamp\.com$/, 'Bandcamp'], [/(^|\.)soundcloud\.com$/, 'SoundCloud'],
  [/(^|\.)instagram\.com$/, 'Instagram'], [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'], [/(^|\.)tiktok\.com$/, 'TikTok'], [/(^|\.)(facebook\.com|fb\.watch)$/, 'Facebook'],
  [/(^|\.)(twitter\.com|x\.com)$/, 'X'], [/(^|\.)threads\.net$/, 'Threads'], [/(^|\.)vimeo\.com$/, 'Vimeo'], [/(^|\.)linktr\.ee$/, 'Linktree'], [/(^|\.)deezer\.com$/, 'Deezer'], [/(^|\.)tidal\.com$/, 'Tidal']];
export function labelled(links) {
  const out = links.map((url) => {
    let host = '';
    try { host = new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch { return null; }
    const hit = LINK_NAMES.find(([re]) => re.test(host));
    return { url, label: hit ? hit[1] : 'Website', host };
  }).filter(Boolean);
  // two of a kind (two websites, a band's and a member's Instagram): say which
  const n = (l) => out.filter((x) => x.label === l).length;
  return out.map((x) => ({ url: x.url, label: n(x.label) > 1 ? (x.label === 'Website' ? x.host : `${x.label} · ${x.url.replace(/^https:\/\/[^/]+\/?/, '').replace(/\/$/, '').slice(0, 30) || x.host}`) : x.label }));
}
const initials = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '★';

// what the poster maker draws (public/js/stage-card.js)
const cardData = (v, url) => jsonData('st-card-data', { act: v.act, plays: v.plays || '', photo: v.photo || '', slug: v.slug, url, link: v.shortUrl || '', gig: v.gig || null, planet: STAGES[v.stage].name, next: STAGES[v.stage + 1] ? STAGES[v.stage + 1].name : '', pledged: v.pledged, paths: v.paths || [] });

export function routes(r, ctx, stage) {
  const withProgress = (v) => ({ ...v, progress: stage.progress(v) });

  r.get('/stage', (req, res) => {
    const all = stage.live().map(withProgress);
    const rising = all.slice().sort((a, b) => stage.stats(stage.bySlug(b.slug)).recent - stage.stats(stage.bySlug(a.slug)).recent).slice(0, 4);
    respond(res, page(ctx, {
      title: 'The TAM Stage: discover, boost, and watch them rise', path: '/stage',
      description: 'New acts on their way to a TAM festival stage. Discover them, boost the ones you love, and watch them move from open nights to a Showcase Night to a festival spot.',
      body: html`<section class="section st-hero"><div class="wrap"><div class="label">TAM’s A&amp;R, out in the open</div>
        <h1 class="chrome gold">The TAM Stage</h1>
        <p class="lede">Every act that asks to play at TAM gets a microverse: their own page, and their path from a first signal to a festival stage. Discover them, boost the ones you love, and help us decide who plays next.</p>
        <p><a class="btn hot" href="/stage/apply">Ask to play at TAM</a> <a class="btn hot" href="/stage/start">💜 Bring an artist you love</a> <a class="btn ghost" href="#acts">Discover acts</a></p></div></section>
      ${rising.length ? html`<section class="section"><div class="wrap"><h2 class="chrome">Rising this week</h2><div class="st-grid">${rising.map(card)}</div></div></section>` : ''}
      <section class="section" id="acts"><div class="wrap"><h2 class="chrome">Every act on the path</h2>
        ${all.length ? html`<div class="st-filter" role="group" aria-label="Show acts at">${[['all', 'All']].concat(STAGES.slice(1).map((s) => [s.id, s.name])).map(([k, v], i) => html`<button type="button" class="${i ? '' : 'on'}" data-st-filter="${k}">${v}</button>`)}</div>
        <div class="st-grid" id="st-all">${all.sort((a, b) => b.stage - a.stage || b.boosts - a.boosts).map((v) => html`<div data-st="${STAGES[v.stage].id}">${card(v)}</div>`)}</div>`
        : html`<p class="muted">The first acts are building their pages now.</p>`}</div></section>
      <section class="section"><div class="wrap st-how"><div><h2 class="chrome">The path</h2>${pathList()}</div>
        <div><h2 class="chrome">How you help</h2><ul class="st-help"><li><b>Boost</b> the acts you love: once a day each. It’s a signal TAM’s A&amp;R team watches.</li>
        <li><b>TAM Club members</b> earn a point for boosting, and a scout bonus every time an act you backed moves up a planet. <a href="/club">Join the club</a>.</li>
        <li><b>Come and see them</b> at the open nights and a Showcase Night, and bring a friend.</li></ul></div></div></section>`,
    }));
  });

  // how to play at TAM: the steps, then the application
  const steps = () => html`<ol class="st-steps">
    <li><b>1</b><div><strong>Apply</strong><span>Choose what you’d like to play and tell us about your crowd and your story. Five minutes.</span></div></li>
    <li><b>2</b><div><strong>Get your page, straight away</strong><span>Your own page on the TAM Stage: your microverse. Share it from day one.</span></div></li>
    <li><b>3</b><div><strong>Build it and gather pledges</strong><span>Add photos, videos and your socials. Make a poster or a card for friends, fans and family to <b>pledge to see you live</b>. The more you add and the more pledges you get, the faster you move.</span></div></li>
    <li><b>4</b><div><strong>TAM reviews and books you</strong><span>We put your page live on the TAM Stage, rate you, and book you as you move up: open nights, a Showcase Night, your own night, a festival.</span></div></li></ol>`;
  const num = (name, label, ph = '') => html`<label class="field"><span>${label}</span><input name="${name}" inputmode="numeric" maxlength="12" placeholder="${ph}"></label>`;

  r.get('/play', (req, res) => { res.writeHead(302, { Location: '/stage/apply' }); res.end(); });
  r.get('/stage/apply', (req, res, { url }) => {
    const pre = String(url.searchParams.get('for') || '');
    respond(res, page(ctx, {
      title: 'Apply to play at TAM', path: '/stage/apply',
      description: 'Apply to play at TAM: the open mic, the Junior & Youth Open Mic, a Showcase Night, Friday Night Live, a festival, or propose your own show. You get your own TAM Stage page straight away.',
      body: html`<section class="section"><div class="wrap st-apply"><div>
        <div class="label">The TAM Stage</div><h1 class="chrome gold">Apply to play at TAM</h1>
        <p class="lede">Open mic, Junior &amp; Youth Open Mic, Showcase Night, Friday Night Live, a festival, or your own show: it all starts here, and every act gets its own page and a path to a festival stage.</p>
        <h2 class="st-h">How it works</h2>${steps()}
        <h2 class="st-h">The path</h2>${pathList()}</div>
      <form class="formbox st-form" id="st-apply" novalidate>
        <fieldset><legend>What would you like to play?</legend><p class="small muted">Choose one or more.</p>
          <div class="st-paths">${Object.entries(PATHWAYS).map(([k, p]) => html`<label class="st-pathopt"><input type="checkbox" name="paths" value="${k}" ${pre === k ? 'checked' : ''}><span><b>${p.name}</b><small>${p.blurb}</small></span></label>`)}</div></fieldset>
        <fieldset><legend>You</legend><div class="fields">
          <label class="field"><span>Your name</span><input name="name" maxlength="80" required autocomplete="name"></label>
          <label class="field"><span>Email</span><input name="email" type="email" maxlength="200" required autocomplete="email"></label>
          <label class="field"><span>Act or band name</span><input name="act" maxlength="80" required></label>
          <label class="field"><span>What you play</span><input name="plays" maxlength="120" placeholder="e.g. soul trio, acoustic singer-songwriter"></label>
          <label class="field"><span>Where you’re based</span><input name="from" maxlength="80" placeholder="e.g. Brixton, London"></label>
          <label class="field"><span>Age</span><select name="age" required><option value="">Choose…</option><option value="18+">18 or over (everyone in the act)</option><option value="under18">Someone in the act is under 18</option></select></label>
          <p class="small muted full" data-u18-note hidden>Under 18? A parent or guardian fills in this form, with their own name and email, and is TAM’s contact. Your page stays private until TAM has checked it.</p>
          <label class="field full"><span>Links to your music</span><textarea name="links" rows="2" maxlength="1200" placeholder="Instagram, Spotify, YouTube, SoundCloud: one per line"></textarea></label></div></fieldset>
        <fieldset><legend>Your crowd</legend><p class="small muted">Honest numbers help us find the right stage for you. Leave out what you don’t know.</p><div class="fields">
          ${num('instagram', 'Instagram followers')}${num('tiktok', 'TikTok followers')}${num('spotify', 'Spotify monthly listeners')}${num('youtube', 'YouTube subscribers')}
          ${num('mailing', 'Fans on your mailing list or WhatsApp')}${num('bring', 'People you could bring to a TAM show', 'e.g. 15')}
          <label class="field full"><span>Your last gig: where, and how many came?</span><input name="lastGig" maxlength="200" placeholder="e.g. The Windmill, 3 October: about 40"></label>
          <label class="field full"><span>Your biggest show so far</span><input name="biggest" maxlength="200"></label>
          <label class="field full"><span>Have you sold tickets to your own show?</span><select name="sold"><option value="">Choose…</option><option value="yes">Yes, regularly</option><option value="some">Once or twice</option><option value="no">Not yet</option></select></label></div></fieldset>
        <fieldset><legend>Your story</legend><p class="small muted">What makes people stop scrolling? The best stories travel furthest on social media.</p><div class="fields">
          <label class="field full"><span>Your story in one line</span><input name="hook" maxlength="200" placeholder="e.g. A nurse who writes soul songs on night shifts"></label>
          <label class="field full"><span>What’s happening for you right now?</span><textarea name="now" rows="2" maxlength="400" placeholder="A first single, a tour, a milestone, a comeback…"></textarea></label>
          <label class="field full"><span>About you (this starts the story on your page)</span><textarea name="about" rows="4" maxlength="1500"></textarea></label></div>
          <label class="check"><input type="checkbox" name="filmed"> We’re happy for TAM to film and share clips of us playing</label></fieldset>
        <fieldset><legend>New music on the way?</legend><p class="small muted">TAM hosts release nights: a few artists celebrating their new music together, sharing their crowds instead of each putting on a launch alone.</p><div class="fields">
          <label class="field"><span>What are you releasing?</span><select name="releaseKind"><option value="">Nothing planned yet</option><option value="single">A single</option><option value="ep">An EP</option><option value="album">An album</option></select></label>
          <label class="field"><span>When it comes out</span><input name="releaseDate" type="month" placeholder="e.g. 2027-03"></label>
          <label class="field full"><span>Its title (if you know it)</span><input name="releaseTitle" maxlength="120"></label></div>
          <label class="check"><input type="checkbox" name="releaseNight"> We’d love to share a release night at TAM with other artists</label></fieldset>
        <fieldset data-show-only ${pre === 'show' ? '' : 'hidden'}><legend>Your show</legend><div class="fields">
          <label class="field full"><span>Show title</span><input name="showTitle" maxlength="100"></label>
          <label class="field full"><span>The idea</span><textarea name="showIdea" rows="4" maxlength="1200" placeholder="What happens, who’s on, why people will come"></textarea></label>
          <label class="field"><span>When</span><input name="showWhen" maxlength="120" placeholder="e.g. a Saturday in March"></label>
          ${num('showCrowd', 'How many do you expect?')}
          <label class="field"><span>Ticket price you have in mind</span><input name="showPrice" maxlength="40" placeholder="e.g. £12"></label></div></fieldset>
        <label class="check"><input type="checkbox" name="consent" required> Yes, email me about playing at TAM and my TAM Stage page. <a href="/privacy#stage">Privacy</a></label>
        <button class="btn hot" type="submit">Apply and get my page</button><p class="err" role="status" aria-live="polite"></p>
        <p class="small muted">Applied before? Use the same email: we’ll add this to your application and send your link again.</p></form></div></section>`,
    }));
  });

  r.get('/stage/in', (req, res) => respond(res, page(ctx, {
    title: 'Your TAM Stage page', path: '/stage/in', noindex: true,
    body: html`<section class="section"><div class="wrap narrow"><h1 class="chrome gold">Your TAM Stage page</h1><div class="formbox" id="st-in"><p>Open your page on this device.</p><button class="btn hot" type="button">Open my page</button><p class="err" role="status" aria-live="polite"></p></div>
      <form class="formbox" id="st-relink" hidden novalidate><h2>Get a link to your page</h2><p>Already have a page on the TAM Stage? Type the email TAM has for you and we’ll send you a link to open it.</p>
        <label class="field"><span>Email</span><input name="email" type="email" required autocomplete="email"></label>
        <button class="btn hot" type="submit">Email me a link</button><p class="err" role="status" aria-live="polite"></p>
        <p class="small muted">New to the TAM Stage? <a href="/stage/apply">Apply to play</a>.</p></form></div></section>`,
  })));

  r.get('/stage/me', (req, res) => respond(res, page(ctx, {
    title: 'Your microverse', path: '/stage/me', noindex: true, bodyClass: 'st-me-page',
    body: html`<section class="section"><div class="wrap"><div id="st-me"><p class="muted">Loading your page…</p></div></div></section>`,
  }), 200, { 'Cache-Control': 'no-store' }));

  r.get('/stage/manage', (req, res) => respond(res, layout(ctx, {
    title: 'TAM Stage: A&R', path: '/stage/manage', noindex: true, ambient: null, scripts: ['/js/stage-manage.js'], bodyClass: 'staff',
    body: html`<section class="section"><div class="wrap wide"><div class="shows-top"><div><div class="label">TAM back office</div><h1 class="chrome gold">TAM Stage: A&amp;R</h1></div><div id="anr-who" class="small muted"></div></div>
    <div class="formbox" id="team-login" hidden><h3>Sign in</h3><p class="small muted">Type your work email and we’ll send you a one-tap sign-in link.</p>
    <form id="team-link"><input type="hidden" name="next" value="/stage/manage"><label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required></label>
    <button class="btn hot" type="submit">Email me a link</button><p class="err" role="status" aria-live="polite"></p></form>
    <details class="small"><summary>Use the admin code instead</summary><form id="team-code"><label class="field"><span>Code</span><input name="token" type="password" autocomplete="current-password" required></label>
    <button class="btn ghost" type="submit">Sign in</button><p class="err" role="status" aria-live="polite"></p></form></details></div>
    <div id="anr" hidden></div></div></section>`,
  })));

  // start a pledge page for an artist you love (Sieng, 29 Nov)
  r.get('/stage/start', (req, res) => respond(res, page(ctx, {
    title: 'Start a pledge page for an artist you love', path: '/stage/start',
    description: 'Want to see your favourite artist live at TAM? Start their pledge page. If fans reach the target and they accept TAM’s offer, you get a free VIP ticket.',
    body: html`<section class="section"><div class="wrap narrow"><div class="label">The TAM Stage · for fans</div>
      <h1 class="chrome gold">Bring your favourite artist to TAM</h1>
      <p class="lede">Start a pledge page for an artist you’d love to see live at TAM, Elephant &amp; Castle. Fans pledge to buy a ticket. Reach the target and TAM makes them an offer to play.</p>
      <ol class="st-path"><li><b>1</b><div><strong>Start their page</strong><span>One page per artist: if they have one already, we’ll send you there to pledge.</span></div></li>
        <li><b>2</b><div><strong>Confirm your email</strong><span>The page goes live when you do, and your pledge is the first.</span></div></li>
        <li><b>3</b><div><strong>Get the fans pledging</strong><span>Every pledge is confirmed by email, so TAM knows the crowd is real. The target is ${ctx.stage.fanTarget()} confirmed pledges.</span></div></li>
        <li><b>4</b><div><strong>Win a free VIP ticket</strong><span>If they hit the target and accept TAM’s offer to play, you get a free VIP ticket to the show, because you started it.</span></div></li></ol>
      <form class="formbox" data-fan-start novalidate>
        <label class="field"><span>The artist or band</span><input name="act" maxlength="80" required placeholder="e.g. Finn Askew"></label>
        <label class="field"><span>Their Instagram (profile link or @name)</span><input name="instagram" maxlength="200" required placeholder="https://www.instagram.com/…"></label>
        <label class="field"><span>Their music in a line (optional)</span><input name="plays" maxlength="120" placeholder="e.g. Indie pop from south London"></label>
        <label class="field"><span>Why should people see them live?</span><textarea name="why" rows="3" maxlength="600" required placeholder="Saw them in Peckham last month and…"></textarea></label>
        <label class="field"><span>Your first name</span><input name="name" maxlength="40" required autocomplete="given-name"></label>
        <label class="field"><span>Your email</span><input name="email" type="email" maxlength="200" required autocomplete="email"></label>
        <label class="check small"><input type="checkbox" name="adult"> The artist (and everyone in the band) is 18 or over</label>
        <label class="check small"><input type="checkbox" name="consent"> Email me about this page and my VIP ticket. <a href="/privacy#stage">Privacy</a></label>
        <button class="btn hot" type="submit">Start their page</button><p class="err" role="status" aria-live="polite"></p></form>
      <p class="small muted">Fan pages show the artist’s name, a link to their Instagram and why you love them. They’re clearly marked as started by a fan, and TAM can take a page down. If the artist wants it, it’s theirs: they can claim it and run it themselves.</p>
    </div></section>`,
  })));
  r.get('/stage/start/confirm', async (req, res, { url }) => {
    const r0 = await ctx.stage.confirmFanPage(url.searchParams.get('t'));
    respond(res, page(ctx, { title: r0 && !r0.expired ? 'Your page is live' : 'That link didn’t work', noindex: true,
      body: html`<section class="section"><div class="wrap narrow">${r0 && !r0.expired
        ? html`<h1 class="chrome gold">${r0.a.act}’s page is live 🎉</h1><p class="lede">Your pledge is the first. Now share it: every confirmed pledge gets ${r0.a.act} closer to an offer to play TAM, and you closer to your free VIP ticket.</p><p><a class="btn hot" href="/stage/${r0.a.slug}">See the page</a></p>`
        : html`<h1 class="chrome">That link didn’t work</h1><p>${r0 && r0.expired ? 'It has expired (they last 48 hours).' : 'It may have been used already.'} You can <a href="/stage/start">start the page again</a>.</p>`}</div></section>` }), r0 && !r0.expired ? 200 : 400);
  });
  r.get('/stage/pledge', async (req, res, { url }) => {
    const r0 = await ctx.stage.confirmPledge(url.searchParams.get('t'));
    respond(res, page(ctx, { title: r0 && !r0.expired ? 'Pledge confirmed' : 'That link didn’t work', noindex: true,
      body: html`<section class="section"><div class="wrap narrow">${r0 && !r0.expired
        ? html`<h1 class="chrome gold">Pledge confirmed ✓</h1><p class="lede">Thank you: your pledge for ${r0.a.act} counts. We’ll email you when they’re booked at TAM. Share their page so your friends pledge too.</p><p><a class="btn hot" href="/stage/${r0.a.slug}">Back to ${r0.a.act}</a></p>`
        : html`<h1 class="chrome">That link didn’t work</h1><p>${r0 && r0.expired ? 'It has expired (they last 7 days): pledge again on their page.' : 'It may have been used already. If you’ve confirmed, your pledge counts.'}</p>`}</div></section>` }), r0 && !r0.expired ? 200 : 400);
  });

  // Artists with a full story page: it takes the place of the plain bio on their microverse.
  // Vivian, 17 Dec: Harry Yates's page "is so much more detailed and interesting"; Lucia's family filled in a detailed questionnaire.
  // Vivian, 18 Dec: no scrolling box, "the page should feel like a dedicated artist profile, with a natural narrative":
  // the story leads the page, grows to its full height (public/js/stage.js) and the pledge box follows.
  const STORY_PAGES = { 'harry-yates': '/stories/harry-yates/', 'lucia-jerez': '/stories/lucia-jerez/' };

  // an act's microverse
  r.get('/stage/:slug', (req, res, { params }) => {
    const a = stage.bySlug(params.slug);
    const owner = a && stage.artistOf(req);
    const shared = a && a.status !== 'live' && stage.isPublic(a);
    const preview = a && a.status !== 'live' && !shared && ((owner && owner.id === a.id) || ctx.isDoor(req));
    if (!a || (a.status !== 'live' && !preview && !shared)) {
      return respond(res, page(ctx, { title: 'Not here', noindex: true, body: html`<section class="section"><div class="wrap narrow"><h1 class="chrome">This page isn’t public yet</h1><p>New TAM Stage pages stay private until the artist (or TAM) makes them shareable.</p><p><b>Is it your page?</b> Open it from the email TAM sent you, or <a class="btn hot small" href="/stage/in">get a link to open it</a></p><p class="small muted">Looking for someone else? <a href="/stage">Discover the acts on the TAM Stage</a>.</p></div></section>` }), 404);
    }
    if (!preview) stage.viewed(a, req);
    const v = withProgress(stage.publicView(a));
    const next = STAGES[v.stage + 1];
    const url = `${ctx.cfg.siteUrl}/stage/${v.slug}`;
    const story = STORY_PAGES[v.slug];
    const listen = v.music.map((m) => musicOf(m, { bandcamp: v.bandcamp })).find(Boolean) || null;
    const follow = labelled(v.links);
    respond(res, page(ctx, {
      title: `${v.act} · TAM Stage`, path: `/stage/${v.slug}`, og: v.photo || undefined, noindex: preview || shared, bodyClass: `st-page vibe-${v.vibe}`, ambient: null,
      description: v.gig ? `${v.act} plays ${v.gig.title} at TAM on ${v.gig.weekday} ${v.gig.day} ${v.gig.month}. Get tickets, and pledge to give ${v.act} their own headline show at TAM.`
        : `${v.act}${v.plays ? `: ${v.plays}` : ''}. On the TAM Stage at ${STAGES[v.stage].name}${next ? `, on the way to ${next.name}` : ''}. Pledge to see them live.`,
      body: html`${preview ? html`<p class="st-preview">Preview: only you${owner ? '' : ' (TAM staff)'} can see this until TAM puts it live.</p>` : ''}
      ${story ? html`<section class="st-story"><iframe src="${story}" title="${v.act}" data-story scrolling="no" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe></section>` : ''}
      ${shared ? html`<p class="st-preview">New on the TAM Stage: ${v.act} has just applied to play at TAM. Pledge to see them live and help them get booked.</p>` : ''}
      <section class="st-top"><div class="wrap st-top-grid ${v.photo ? 'has-photo' : ''}">
        <div class="st-hero-pic">${v.photo ? html`<img src="${v.photo}" alt="${v.act}" width="560" height="560" fetchpriority="high">` : html`<span aria-hidden="true">${initials(v.act)}</span>`}</div>
        <div class="st-id"><div class="label">${v.jom ? 'JOM Youth Music × TAM Stage' : v.festival ? 'TAM festival artist' : 'Artist on the TAM Stage'}</div>${v.jom ? html`<p class="st-jom"><img src="/img/jom/jom-logo.png" alt="" width="28" height="28"> A young artist with JOM Youth Music · <a href="/jom/${v.jom.slug}">their JOM page</a></p>` : ''}<h1>${v.act}</h1>
          ${v.plays ? html`<p class="st-plays">${v.plays}</p>` : ''}${v.from ? html`<p class="st-from">📍 ${v.from}</p>` : ''}
          ${v.highlights.length ? html`<ul class="st-highlights">${v.highlights.map((h) => html`<li>${h}</li>`)}</ul>` : ''}
          ${v.gig ? gigFeature(v) : ''}${v.fan ? fanFeature(v) : ''}
          <div class="st-cta"><a class="btn hot" href="#pledge">${v.festival ? '🎤 Pledge a headline show' : '🎟 Pledge to see them live'}</a>${listen ? html`<a class="btn ghost" href="#listen">▶ Listen</a>` : v.youtube ? html`<a class="btn ghost" href="#watch">▶ Watch</a>` : ''}
            <span class="st-cta-n"><b data-pledged>${v.pledged}</b> pledged</span></div>
          ${follow.length ? html`<ul class="st-follow" aria-label="Follow ${v.act}">${follow.slice(0, 6).map((l) => html`<li><a href="${l.url}" target="_blank" rel="noopener">${l.label}</a></li>`)}</ul>` : ''}
          <div class="st-share" data-share data-url="${url}" data-text="${v.act} on the TAM Stage: listen, and pledge to see them live at TAM" data-title="${v.act} · TAM Stage">
            <button class="btn ghost small" type="button" data-native hidden>Share</button><a class="btn ghost small" href="https://wa.me/?text=${encodeURIComponent(v.gig ? `${v.act} is playing TAM on ${v.gig.weekday} ${v.gig.day} ${v.gig.month}! Get tickets and pledge for their own headline show: ${url}` : `Pledge to see ${v.act} live at TAM: ${url}`)}" target="_blank" rel="noopener">WhatsApp</a><button class="btn ghost small" type="button" data-copy>Copy link</button>
            <button class="btn ghost small" type="button" data-poster>🖼 Make a poster</button></div>
          ${cardData(v, url)}
        </div>
      </div></section>
      <section class="section st-sec"><div class="wrap st-body">
        <div class="st-main">
          ${listen ? html`<section class="st-block" id="listen"><h2 class="st-h">Listen</h2>${rawHtml(musicEmbedHtml(listen, v.act))}</section>` : ''}
          ${v.youtube ? html`<section class="st-block" id="watch"><h2 class="st-h">Watch</h2><div class="aw-embed aw-yt st-video"><iframe src="https://www.youtube-nocookie.com/embed/${v.youtube}" title="${v.act}, live" loading="lazy" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe></div></section>` : ''}
          ${!story ? html`<section class="st-block st-about"><h2 class="st-h">About ${v.act}</h2>
            ${v.bio ? html`<div class="prose">${v.bio.split(/\n\s*\n/).map((p) => html`<p>${p}</p>`)}</div>` : html`<div class="prose st-intro"><p><b>${v.act}</b>${v.plays ? html` (${v.plays.replace(/^./, (c) => c.toLowerCase())})` : ''} is new on the TAM Stage${v.from ? html`, from ${v.from}` : ''}, and on the way to a night at TAM.</p>
            <p>Want to see them live? <a href="#pledge">Pledge</a> and tell your friends: every pledge shows TAM there’s a crowd, and brings their show at TAM closer.</p></div>`}</section>` : ''}
          ${v.quote ? html`<figure class="st-quote"><blockquote>“${v.quote.text}”</blockquote><figcaption>${v.quote.source}</figcaption></figure>` : ''}
        </div>
        <aside class="st-side">
          ${pledgeBox(v)}
          ${follow.length || v.epk ? html`<div class="st-linkbox"><h2>Follow ${v.act}</h2><ul class="st-links">${follow.map((l) => html`<li><a href="${l.url}" target="_blank" rel="noopener"><b>${l.label}</b> ↗</a></li>`)}${v.epk ? html`<li><a href="${v.epk}" target="_blank" rel="noopener"><b>Press kit (EPK)</b> ↓</a></li>` : ''}</ul></div>` : ''}
          ${v.backers.length ? html`<h2>Early backers</h2><p class="st-backers">${v.backers.join(' · ')}</p>` : ''}
        </aside>
        <div class="st-more">
          ${v.posts.length ? html`<h2 class="st-h">From ${v.act}</h2><div class="aw-grid st-posts">${v.posts.map((p) => html`<figure class="aw-post">${rawHtml(embedHtml(p))}${p.caption ? html`<figcaption>${p.caption}</figcaption>` : ''}</figure>`)}</div>` : ''}
          ${v.audience ? audienceSection(v) : ''}
        </div>
      </div></section>
      <section class="section st-journey"><div class="wrap st-journey-grid">
        <div>${microverse(v, { size: 420 })}</div>
        <div><div class="label">${v.act} on the TAM Stage · ${STAGES[v.stage].planet}</div><h2 class="st-h">The road to a TAM festival stage</h2>
          <p class="small">Every act on the TAM Stage has a path: ${STAGES.slice(1).map((x) => x.name).join(', ')}. Pledges and boosts from fans move ${v.act} along it.</p>
          <div class="st-next">${next ? html`<p><b>${Math.round(v.progress * 100)}%</b> of the way to <b>${next.name}</b>: ${next.blurb}</p>
            <ul class="st-goals">${v.goals.map((g) => html`<li class="${g.done ? 'done' : ''}"><i style="--p:${g.part}"></i>${g.label}</li>`)}</ul>` : html`<p><b>A festival act.</b> They’ve reached the top of the TAM Stage.</p>`}</div>
          <div class="st-boost"><button class="btn ghost" type="button" data-boost="${v.slug}">✦ Boost ${v.act}</button><b data-boosts>${v.boosts}</b><span>boosts</span></div>
          <p class="small muted" data-boost-msg role="status" aria-live="polite">One boost a day. TAM Club members earn a point, and a scout bonus when ${v.act} moves up.</p>
          <p class="small"><a href="/stage">More acts on the TAM Stage</a> · <a href="/stage/apply">Ask to play at TAM</a></p></div>
      </div></section>`,
    }));
  });
}
