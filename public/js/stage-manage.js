// Staff: /stage/manage. TAM's A&R board: who's waiting for review, every act
// on the path by planet with its score and the suggested next step, and each
// act's ratings, notes, history and decisions.

import { $, api, formMessage } from './lib.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const root = $('#anr');
const when = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
const ACTIONS = { review: '👀 Review', advance: '⬆ Move up', rate: '★ Rate', nudge: '👋 Nudge', wait: '…', none: '' };
let D = null, tab = 'review', open = null;

function signIn() {
  $('#team-login').hidden = false;
  $('#team-link').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('/api/staff/link', { method: 'POST', body: { email: e.target.email.value, next: e.target.next.value } }); formMessage(e.target, 'If you’re on TAM’s team, a sign-in link is on its way.', true); } catch (err) { formMessage(e.target, err.message); }
  });
  $('#team-code').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('/api/staff/login', { method: 'POST', body: { token: e.target.token.value } }); location.reload(); } catch (err) { formMessage(e.target, err.message); }
  });
}

async function load() { D = await api('/api/stage/manage'); }
async function start() {
  try { await load(); } catch { return signIn(); }
  root.hidden = false;
  $('#anr-who').innerHTML = `${esc(D.me.name)} · <button class="linkish" type="button" id="anr-out">Sign out</button>`;
  $('#anr-out').onclick = async () => { await api('/api/staff/signout', { method: 'POST', body: {} }).catch(() => {}); location.reload(); };
  if (!D.counts.review) tab = 'path';
  draw();
}

const lastApp = (a) => a.applications[a.applications.length - 1] || null;
const n = (v) => (v === null || v === undefined ? '' : Number(v).toLocaleString('en-GB'));
const card = (a) => `<button type="button" class="anr-card" data-open="${a.id}">
  ${a.photo ? `<img src="${esc(a.photo)}" alt="" width="48" height="48">` : '<span class="anr-noimg">✦</span>'}
  <span><b>${esc(a.act)}</b>${a.jom ? '<small class="anr-jom">JOM · young artist</small>' : ''}<small>${esc(a.plays || '')}</small><small>🎟 ${a.stats.pledged} pledged${a.stats.christmas ? ` (🎄 ${a.stats.christmas} for Christmas)` : ''} · ✦ ${a.stats.boosts} · ★ ${a.stats.rating.avg || '–'} · ${a.stats.views} views</small>
  ${lastApp(a) ? `<small class="anr-paths">${lastApp(a).paths.map((k) => esc((D.pathways[k] || {}).name || k)).join(' · ')}${lastApp(a).draw.bring ? ` · brings ~${n(lastApp(a).draw.bring)}` : ''}${lastApp(a).show ? ' · 💡 show idea' : ''}${lastApp(a).release ? ` · 🎵 ${esc(RELEASE_KIND[lastApp(a).release.kind] || '')} ${esc(lastApp(a).release.date ? monthName(lastApp(a).release.date) : '')}` : ''}</small>` : ''}
  ${a.suggest.action !== 'wait' && ACTIONS[a.suggest.action] ? `<em class="anr-sug ${a.suggest.action}">${ACTIONS[a.suggest.action]}</em>` : ''}</span>
  <i class="anr-score" title="${SCORE_HELP}">${a.score}<small>/100</small></i>${a.stillPlay ? '<em class="anr-still" title="Still wants to play">✓ keen</em>' : ''}</button>`;

// What the number and the tabs mean, said on the board itself.
const SCORE_HELP = 'A&R score out of 100: your team’s ratings (up to 50), fan support from pledges and boosts (25), momentum this week (15) and how complete their page is (10). Not a pledge count.';
const TAB_HELP = {
  review: 'Artists who have finished their page and sent it to TAM to check. Approve it to put them on the path, or send it back with a note.',
  path: 'Live on the TAM Stage: approved by TAM and moving along the path (Signal, Orbit, Open Night, Showcase, Headline, Festival).',
  draft: 'They’ve applied, or TAM made them a page from their email, but they haven’t sent it in to check yet. Their page is private unless they’ve made it shareable.',
  off: 'Paused or declined by TAM. You can put them back on the path any time.',
  releases: 'Acts with new music coming out, from their application, by month: line up a few with releases close together for a shared release night. Tick London only for acts based in London.',
  email: 'An act emailed us their bio, videos and photos? Make their page from it here, so they don’t have to send it all again. Paste the email, check what’s filled in, add a photo, and we’ll email them a link to sign in and make it their own.',
  how: '',
};
function draw() {
  const by = (st) => D.artists.filter((a) => a.status === st);
  root.innerHTML = `<nav class="cm-tabs">${[['review', `To review (${D.counts.review})`], ['path', `On the path (${D.counts.live})`], ['draft', `Applied, building their page (${D.counts.draft})`], ['off', `Paused or declined (${D.counts.paused + D.counts.declined})`], ['releases', `🎵 Release nights (${releasing().length})`], ['email', '➕ Page from an email'], ['how', 'How we decide']].map(([k, v]) => `<button type="button" class="${tab === k ? 'on' : ''}" data-tab="${k}">${v}</button>`).join('')}</nav>
  ${TAB_HELP[tab] ? `<p class="small muted anr-tabhelp">${esc(TAB_HELP[tab])} The number on each act is their <b title="${SCORE_HELP}">A&amp;R score out of 100</b> (ratings, pledges and boosts, momentum, page), not a pledge count.</p>` : ''}
  <div class="anr-wrap"><div id="anr-list"></div><aside id="anr-detail" class="anr-detail"></aside></div>`;
  const list = $('#anr-list');
  if (tab === 'path') {
    list.innerHTML = `<div class="anr-board">${D.stages.slice(1).map((s, i) => `<section><h3>${esc(s.name)} <small>${D.artists.filter((a) => a.status === 'live' && a.stage === i + 1).length}</small></h3>
      ${D.artists.filter((a) => a.status === 'live' && a.stage === i + 1).map(card).join('') || '<p class="muted small">Nobody yet.</p>'}</section>`).join('')}</div>
      <p class="small"><button class="btn ghost small" type="button" data-import>Bring in the Sunday Showcase acts</button> <span class="muted">Adds this season’s showcase acts at the Showcase planet, with their pages.</span></p>`;
  } else if (tab === 'releases') {
    list.innerHTML = releaseNights();
    const lo = $('#anr-london');
    if (lo) lo.onchange = () => { londonOnly = lo.checked; draw(); };
  } else if (tab === 'email') {
    list.innerHTML = fromEmailForm();
    const ef = $('#anr-from-email');
    // keep the links in a pasted email, then fill in what we can straight away
    ef.paste.addEventListener('paste', (e) => { pasteWithLinks(e); setTimeout(() => fillFromEmail(ef), 0); });
  } else if (tab === 'how') {
    list.innerHTML = `<div class="prose small"><h3>The score (0–100)</h3><ul><li><b>50</b>: TAM’s ratings (the average of everyone who rated them, out of 5)</li><li><b>25</b>: fan support (a pledged fan counts as 5, a boost as 1), against the best-supported act</li><li><b>15</b>: momentum: boosts in the last two weeks, and whether that’s rising</li><li><b>10</b>: how complete their page is</li></ul>
      <h3>The planets and their goals</h3><ol>${D.stages.map((s) => `<li><b>${esc(s.name)}</b>: ${esc(s.blurb)}</li>`).join('')}</ol>
      <p>Goals to reach each planet show on the act’s page and in their dashboard. When every goal is met, the board suggests moving them up, but it’s always our call. Moving an act up emails them, and gives every TAM Club member who boosted them a scout bonus.</p>
      <h3>Ratings</h3><ul>${Object.values(D.ratings).map((r) => `<li>${esc(r)}</li>`).join('')}</ul><p>Rate after you’ve watched their video or seen them live. Each person’s ratings are kept separately and averaged.</p></div>`;
  } else {
    const rows = tab === 'off' ? by('paused').concat(by('declined')) : by(tab);
    list.innerHTML = rows.length ? `<div class="anr-col">${rows.map(card).join('')}</div>` : `<p class="muted">${tab === 'review' ? 'Nothing waiting for review.' : 'Nobody here.'}</p>`;
  }
  if (open) detail(open);
}

// New music on the way (Vivian, 18 Dec: "curate joint music release nights at TAM"): acts whose
// latest application has a release this month or later (or no date yet), soonest first, by month.
let londonOnly = false;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (ym) => (ym ? `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}` : 'Date to be confirmed');
const RELEASE_KIND = { single: 'Single', ep: 'EP', album: 'Album' };
// "London", a London borough or area people often write instead, or a London postcode (E1, SE15, NW3, WC2…)
const inLondon = (a) => /london|brixton|hackney|camden|peckham|islington|walthamstow|croydon|lewisham|tottenham|shoreditch|dalston|clapham|\b(E|EC|N|NW|SE|SW|W|WC)\d{1,2}[A-Z]?\b/i.test(a.from || '');
function releasing() {
  const now = new Date().toISOString().slice(0, 7);
  return D.artists.filter((a) => a.status !== 'declined' && lastApp(a) && lastApp(a).release && (!lastApp(a).release.date || lastApp(a).release.date >= now))
    .sort((x, y) => (lastApp(x).release.date || '9999').localeCompare(lastApp(y).release.date || '9999'));
}
function releaseNights() {
  const rows = releasing().filter((a) => !londonOnly || inLondon(a));
  const months = [...new Set(rows.map((a) => lastApp(a).release.date))];
  return `<label class="check small"><input type="checkbox" id="anr-london" ${londonOnly ? 'checked' : ''}> London only</label>
    ${rows.length ? months.map((m) => `<section class="anr-rel"><h3>${esc(monthName(m))} <small>${rows.filter((a) => lastApp(a).release.date === m).length}</small></h3>
      ${rows.filter((a) => lastApp(a).release.date === m).map((a) => { const r = lastApp(a).release; return `<div class="anr-rel-row">${card(a)}<p class="small">🎵 <b>${esc(RELEASE_KIND[r.kind] || r.kind)}</b>${r.title ? ` “${esc(r.title)}”` : ''}${a.from ? ` · ${esc(a.from)}` : ''}${inLondon(a) ? ' · <b>London</b>' : ''}${r.night ? ' · ✓ would share a release night' : ''}</p></div>`; }).join('')}</section>`).join('')
    : `<p class="muted">No upcoming releases yet${londonOnly ? ' from London acts' : ''}. Acts tell us about new music when they apply at tam.tv/stage/apply.</p>`}`;
}

// the application: what they want to play, whether they can sell tickets, their story
function application(a) {
  const x = lastApp(a);
  if (!x) return '';
  const d = x.draw, rows = [['Instagram', n(d.instagram)], ['TikTok', n(d.tiktok)], ['Spotify monthly', n(d.spotify)], ['YouTube', n(d.youtube)], ['Mailing list / WhatsApp', n(d.mailing)], ['Could bring', n(d.bring)],
    ['Last gig', d.lastGig], ['Biggest show', d.biggest], ['Sold tickets before', { yes: 'Yes, regularly', some: 'Once or twice', no: 'Not yet' }[d.sold] || '']].filter((r) => r[1]);
  return `<div class="anr-app"><h3>Their application <small class="muted">${esc(when(x.at))}${a.applications.length > 1 ? ` · applied ${a.applications.length} times` : ''}</small></h3>
    <p><b>Wants to play:</b> ${x.paths.map((k) => esc((D.pathways[k] || {}).name || k)).join(' · ')}${a.age ? ` · <b>Age:</b> ${a.age === 'under18' ? 'someone is under 18' : '18+'}` : ''}</p>
    ${rows.length ? `<dl class="anr-dl">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : '<p class="small muted">No crowd numbers given.</p>'}
    ${x.story.hook ? `<p><b>Story in a line:</b> “${esc(x.story.hook)}”</p>` : ''}${x.story.now ? `<p><b>Happening now:</b> ${esc(x.story.now)}</p>` : ''}
    <p class="small">${x.story.filmed ? '🎥 Happy to be filmed and shared' : '🎥 Not said yes to filming'}</p>
    ${x.release ? `<p><b>🎵 New ${esc((RELEASE_KIND[x.release.kind] || x.release.kind).toLowerCase())}${x.release.title ? `: “${esc(x.release.title)}”` : ''}</b> · ${esc(monthName(x.release.date))}${x.release.night ? ' · would share a release night at TAM' : ''}</p>` : ''}
    ${x.show ? `<div class="anr-show"><b>💡 Show idea${x.show.title ? `: ${esc(x.show.title)}` : ''}</b><p class="small">${esc(x.show.idea)}</p><p class="small">${[x.show.when && `When: ${esc(x.show.when)}`, x.show.crowd && `Expects ${n(x.show.crowd)}`, x.show.price && `Tickets ${esc(x.show.price)}`].filter(Boolean).join(' · ')}</p></div>` : ''}</div>`;
}

// Make an act's page from the email they sent (Vivian, 1 Dec: "incorporate all the information they've
// already sent us ... rather than asking them to provide everything again").
function fromEmailForm() {
  return `<form id="anr-from-email" class="anr-from-email">
    <label class="field"><span>Paste their email (we pick out their address and links; nothing is saved from this box)</span><textarea name="paste" rows="7" placeholder="Hi, I’m a local singer…"></textarea></label>
    <p><button class="btn ghost small" type="button" data-fill>Fill in from the email</button></p>
    <div class="anr-grid">
      <label class="field"><span>Act name *</span><input name="act" maxlength="80" required></label>
      <label class="field"><span>Contact name</span><input name="name" maxlength="80"></label>
      <label class="field"><span>Their email * (private: never shown on the page)</span><input name="email" type="email" required></label>
      <label class="field"><span>What they play</span><input name="plays" maxlength="120" placeholder="Acoustic soul and blues duo"></label>
      <label class="field"><span>Where from</span><input name="from" maxlength="80"></label>
    </div>
    <label class="field"><span>Bio (public: no phone numbers, emails, ages or schools)</span><textarea name="bio" rows="5" maxlength="1500"></textarea></label>
    <label class="field"><span>Videos: YouTube, Instagram, TikTok or Facebook links, one per line (the first YouTube one goes at the top)</span><textarea name="videos" rows="3"></textarea></label>
    <label class="field"><span>Links: website, socials, Spotify, EPK, one per line</span><textarea name="links" rows="3"></textarea></label>
    <label class="field"><span>Photo (save it from their email, then choose it here)</span><input name="photo" type="file" accept="image/jpeg,image/png,image/webp"></label>
    <label class="field"><span>EPK (save the PDF from their email, then choose it here; up to 10MB). Already made their page? Use the same email here to add an EPK to it.</span><input name="epk" type="file" accept="application/pdf,.pdf"></label>
    <label class="check"><input type="checkbox" name="epkPublic"> Show the EPK on their page as “Press kit” (only if it has no phone number or home address; otherwise only the team sees it)</label>
    <fieldset class="field"><legend>Is anyone in the act under 18? *</legend>
      <label class="check"><input type="radio" name="age" value="18+" required> No, everyone is 18 or over</label>
      <label class="check"><input type="radio" name="age" value="under18"> Yes: the page stays private and the invite goes to a parent or guardian</label></fieldset>
    <label class="check"><input type="checkbox" name="live"> Put their page live on the TAM Stage now (otherwise it stays private until they send it in)</label>
    <label class="check"><input type="checkbox" name="send" checked> Email them a link to sign in and make the page their own (the team gets a copy)</label>
    <label class="field"><span>Note for the team (optional, never shown to them)</span><input name="note" maxlength="1000" placeholder="Played the open mic in November"></label>
    <button class="btn hot" type="submit">Make their page</button><p class="err" role="status"></p></form>`;
}

// What we can pick out of a pasted email: their address, video links and other links.
function fillFromEmail(f) {
  const txt = f.paste.value;
  const urls = [...new Set((txt.match(/https?:\/\/[^\s<>"')\]]+/g) || []).map((u) => u.replace(/[.,;:!?]+$/, '')))];
  const video = (u) => /youtu\.?be|instagram\.com\/(reel|p)\/|tiktok\.com\/@[^/]+\/video|facebook\.com\/.*videos?/i.test(u);
  const mail = (txt.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) || []).find((m) => !/tam\.tv$|vivianchiu|seanvantran/i.test(m));
  if (mail && !f.email.value) f.email.value = mail;
  if (!f.videos.value) f.videos.value = urls.filter(video).join('\n');
  if (!f.links.value) f.links.value = urls.filter((u) => !video(u) && !/google\.com\/url|tam\.tv/i.test(u)).join('\n');
  const as = txt.match(/(?:perform|play|playing|performing|known)\s+as\s+([A-Z][\w&'’ .-]{1,40}?)(?=[,.\n]| offering| and | with |$)/);
  if (as && !f.act.value) f.act.value = as[1].trim();
  if (!f.bio.value) f.bio.value = bioFromEmail(txt);
}

// A first draft of their bio from the email itself (Vivian, 3 Dec: "the page doesn't have any details taken from
// the email"): the paragraphs about them, without the greeting, the sign-off, links, phone numbers, email
// addresses or the earlier emails quoted below it. The team checks it before saving: it's public.
function bioFromEmail(txt) {
  const body = txt.split(/\n\s*(?:On .{5,120}wrote:|-{3,} ?Forwarded message|From: )/)[0];
  const skip = /^(hi|hello|dear|hey)\b|hope (you|this)|^(many )?thanks|^thank you|^best|^kind regards|^regards|^cheers|^links?:|^sent from|we'?d love to|i wanted to reach out|^>|https?:\/\/|\blink\b|@|\+?\(?\d[\d\s()-]{8,}\d|attached|set ?list|\bEPK\b/i;
  const paras = body.split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, ' ').trim()).filter((p) => p.length > 40 && !skip.test(p));
  return paras.join('\n\n').slice(0, 1500);
}

// Pasting from Gmail keeps only the words of a link ("Showreel: Link"), not where it goes. When the paste has
// the email's formatting, write each link out after its words so the videos and links can be picked out.
function pasteWithLinks(e) {
  const html = e.clipboardData && e.clipboardData.getData('text/html');
  if (!html) return;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('a[href]').forEach((a) => {
    let href = a.getAttribute('href') || '';
    const g = /google\.com\/url\?q=([^&]+)/.exec(href); if (g) { try { href = decodeURIComponent(g[1]); } catch (err) { /* keep it */ } }
    if (/^https?:/i.test(href) && !a.textContent.includes(href)) a.append(` ${href} `);
  });
  doc.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
  doc.querySelectorAll('p, div, li, tr, h1, h2, h3, blockquote').forEach((b) => b.append('\n'));
  const text = (doc.body.textContent || '').replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) return;
  e.preventDefault();
  const t = e.target, at = t.selectionStart, end = t.selectionEnd;
  t.value = t.value.slice(0, at) + text + t.value.slice(end);
  t.selectionStart = t.selectionEnd = at + text.length;
}

const readEpk = (file) => new Promise((ok, no) => {
  if (!file) return ok('');
  if (file.size > 10 * 1024 * 1024) return no(new Error('That EPK is over 10MB: ask them for a smaller PDF.'));
  if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) return no(new Error('The EPK needs to be a PDF.'));
  const r = new FileReader(); r.onload = () => ok(String(r.result).replace(/^data:[^;]*;/, 'data:application/pdf;')); r.onerror = () => no(new Error('Couldn’t read that EPK.')); r.readAsDataURL(file);
});

const readPhoto = (file) => new Promise((ok, no) => {
  if (!file) return ok('');
  if (file.size > 8 * 1024 * 1024) return no(new Error('That photo is over 8MB: choose a smaller one.'));
  const img = new Image(), url = URL.createObjectURL(file);
  img.onload = () => { // shrink to 1400px on the long side, as a JPEG, so it fits
    const k = Math.min(1, 1400 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    ok(c.toDataURL('image/jpeg', 0.85));
  };
  img.onerror = () => no(new Error('That file isn’t a photo we can read.'));
  img.src = url;
});

function detail(id) {
  open = id;
  const a = D.artists.find((x) => x.id === id);
  const box = $('#anr-detail');
  if (!a) { box.innerHTML = ''; return; }
  const mine = a.ratings[D.me.name] || {};
  const st = a.stats;
  box.innerHTML = `<button class="linkish small" type="button" data-close>Close</button>
    <div class="anr-head">${a.photo ? `<img src="${esc(a.photo)}" alt="" width="88" height="88">` : ''}<div><h2>${esc(a.act)}</h2><p class="small">${esc(a.plays || '')}${a.from ? ` · ${esc(a.from)}` : ''}${a.epk ? ` · <a href="${esc(a.epk.url)}" target="_blank" rel="noopener">📎 EPK</a>${a.epk.public ? ' (on their page)' : ' (team only)'}` : ''}</p>
    <p class="small">${esc(D.stages[a.stage].name)} · ${esc(a.status)} · came from ${esc(a.source)} · ${esc(when(a.createdAt))}${a.invitedAt ? ` · invited ${esc(when(a.invitedAt))}` : ''}${a.enquiry ? ` · ${esc(a.enquiry)}` : ''}</p>
    ${a.stillPlay ? `<p class="anr-suggest advance"><b>✓ Still wants to play</b> (${esc(when(a.stillPlay.at))})${a.stillPlay.when ? `: ${esc(a.stillPlay.when)}` : ''}${a.stillPlay.note ? `<br><small>${esc(a.stillPlay.note)}</small>` : ''}</p>` : ''}
    <p class="small"><a href="/stage/${esc(a.slug)}" target="_blank">Their microverse ↗</a>${a.youtube ? ` · <a href="https://www.youtube.com/watch?v=${esc(a.youtube)}" target="_blank" rel="noopener">Video ↗</a>` : ''}${a.email ? ` · <a href="mailto:${esc(a.email)}">${esc(a.email)}</a>` : ''}</p></div><i class="anr-score big">${a.score}</i></div>
    ${a.fan ? `<div class="anr-suggest advance"><b>💜 Fan-started pledge page</b> by ${esc(a.founder ? a.founder.name : 'a fan')}${a.founder ? ` (<a href="mailto:${esc(a.founder.email)}">${esc(a.founder.email)}</a>${a.founder.verified ? ', confirmed' : ', not confirmed yet: the page goes live when they do'})` : ''}
      <br>${st.pledged} of ${a.fan.target} confirmed pledges${a.targetHitAt ? ` · target reached ${esc(when(a.targetHitAt))}` : ''} · offer: <b>${esc(a.fan.offer || 'none yet')}</b>${a.founder && a.founder.vip ? ` · <b>founder’s free VIP ticket earned</b> (${esc(when(a.founder.vip))})` : ''}
      <br>If they reach the target and accept, the founder gets a free VIP ticket. Instagram: <a href="https://www.instagram.com/${esc(a.fan.instagram)}/" target="_blank" rel="noopener">@${esc(a.fan.instagram)}</a>
      <div class="row-btn small" style="margin-top:8px">${[['offered', 'Offer made'], ['accepted', 'They accepted'], ['declined', 'They declined'], ['', 'Clear']].map(([k, v]) => `<button class="btn ${a.fan.offer === k && k ? 'hot' : 'ghost'} small" type="button" data-offer="${k}">${v}</button>`).join('')}
      <label class="small">Target <input type="number" min="5" max="2000" value="${a.fan.target}" data-target style="width:80px"></label><button class="btn ghost small" type="button" data-set-target>Set</button></div></div>` : ''}
    <p class="anr-suggest ${a.suggest.action}"><b>Suggested:</b> ${esc(a.suggest.text)}</p>
    ${application(a)}
    <div class="cm-tiles small">${[['Pledged', st.pledged], ['Boosts', st.boosts], ['Last 2 weeks', st.recent], ['Views', st.views], ['Shares', st.shares], ['Rating', st.rating.avg || '–'], ['Raters', st.rating.raters]].map(([k, v]) => `<div><b>${v}</b><span>${k}</span></div>`).join('')}</div>
    ${st.pledgers ? `<p class="small">🎟 ${st.pledged} people from ${st.pledgers} pledge${st.pledgers === 1 ? '' : 's'} · <a href="/api/stage/manage/${a.id}/pledges.csv">Download who pledged (CSV)</a>: email them when ${esc(a.act)} is on sale.</p>` : ''}
    ${a.goals.length ? `<h3>Goals for ${esc(D.stages[a.stage + 1].name)}</h3><ul class="st-goals">${a.goals.map((g) => `<li class="${g.done ? 'done' : ''}"><i style="--p:${g.part}"></i>${esc(g.label)}</li>`).join('')}</ul>` : ''}
    ${a.bio ? `<details><summary>Their story</summary><p class="small">${esc(a.bio)}</p></details>` : ''}
    ${a.circuit || a.message ? `<p class="small muted">${esc(a.circuit)} ${esc(a.message || '')}</p>` : ''}
    <h3>Decide</h3><form class="anr-decide" data-id="${a.id}"><label class="field"><span>Message to them (optional, goes in the email)</span><textarea name="message" rows="2" maxlength="1000"></textarea></label>
      <div class="row-btn">${a.status === 'review' || a.status === 'draft' ? '<button class="btn hot small" data-act="approve">Put their page live</button><button class="btn ghost small" data-act="sendBack">Send back with a note</button>' : ''}
      ${a.status === 'live' ? `${a.stage < 5 ? `<button class="btn hot small" data-act="advance">Move up to ${esc(D.stages[a.stage + 1].name)}</button>` : ''}${a.stage > 1 ? '<button class="btn ghost small" data-act="back">Move back a planet</button>' : ''}` : ''}
      ${a.status === 'live' || a.status === 'review' ? '<button class="btn ghost small" data-act="pause">Pause</button><button class="btn ghost small" data-act="decline">Not for now</button>' : ''}
      ${['paused', 'declined'].includes(a.status) ? '<button class="btn ghost small" data-act="restore">Put back on the path</button>' : ''}</div>
      <label class="check small"><input type="checkbox" name="email"> Email them when it’s “Not for now” (kindly)</label><p class="err" role="status"></p></form>
    <h3>They played</h3><p class="row-btn small">${[['open', 'An open night'], ['showcase', 'A Sunday Showcase'], ['headline', 'Headline or support']].map(([k, v]) => `<button class="btn ${a.played[k] ? 'hot' : 'ghost'} small" type="button" data-played="${k}" data-on="${a.played[k] ? '' : '1'}">${a.played[k] ? '✓ ' : ''}${v}${a.played[k] ? ` · ${esc(a.played[k])}` : ''}</button>`).join('')}</p>
    <h3>Your rating</h3><form class="anr-rate" data-id="${a.id}">${Object.entries(D.ratings).map(([k, v]) => `<label class="anr-stars"><span>${esc(v)}</span><select name="${k}"><option value="">–</option>${[1, 2, 3, 4, 5].map((n) => `<option ${mine[k] === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`).join('')}<button class="btn hot small" type="submit">Save my rating</button></form>
    ${Object.keys(a.ratings).length ? `<p class="small muted">Rated by ${Object.entries(a.ratings).map(([n, r]) => `${esc(n)} (${esc(when(r.at))})`).join(', ')}</p>` : ''}
    <details class="anr-editbox"><summary>Edit the page text</summary><form class="anr-edit" data-id="${a.id}">
      <label class="field"><span>Act</span><input name="act" maxlength="80" value="${esc(a.act)}"></label>
      <label class="field"><span>Plays</span><input name="plays" maxlength="120" value="${esc(a.plays || '')}"></label>
      <label class="field"><span>From</span><input name="from" maxlength="80" value="${esc(a.from || '')}"></label>
      <label class="field"><span>Bio (public, so no phone numbers or emails)</span><textarea name="bio" rows="6" maxlength="1500">${esc(a.bio || '')}</textarea></label>
      <button class="btn hot small" type="submit">Save page text</button>
      ${a.epk || a.bio ? `<button class="btn ghost small" type="button" data-write="${a.id}">✨ ${a.epk ? 'Write it from their EPK' : 'Rewrite it for fans'}</button><span class="small muted"> Claude drafts the story, what they play and where from${a.epk ? ' from the press kit' : ''}, and leaves out anything written to TAM. Check it, then edit here.</span>` : ''}</form></details>
    <h3>Notes (TAM only)</h3><ul class="plain small">${a.notes.map((n) => `<li><b>${esc(n.by)}</b> ${esc(when(n.at))}: ${esc(n.text)}</li>`).join('') || '<li class="muted">No notes yet.</li>'}</ul>
    <form class="anr-note" data-id="${a.id}"><input name="note" maxlength="1000" placeholder="Add a note: saw them at the open mic, great crowd…" aria-label="Add a note"><button class="btn ghost small" type="submit">Add</button></form>
    ${a.decisions.length ? `<h3>History</h3><ul class="plain small">${a.decisions.slice().reverse().map((d) => `<li>${esc(when(d.at))} · ${esc(d.by)} · ${esc(d.action)}${Number.isInteger(d.to) ? ` → ${esc(D.stages[d.to].name)}` : ''}${d.message ? `: “${esc(d.message)}”` : ''}</li>`).join('')}</ul>` : ''}`;
  box.scrollIntoView({ block: 'nearest' });
}

async function act(id, body) {
  const r = await api(`/api/stage/manage/${id}`, { method: 'POST', body });
  await load();
  draw();
  detail(r.artist.id);
}

root.addEventListener('click', async (e) => {
  const t = e.target;
  try {
    if (t.dataset.tab) { tab = t.dataset.tab; open = null; draw(); }
    else if (t.closest('[data-open]')) detail(t.closest('[data-open]').dataset.open);
    else if (t.closest('[data-close]')) { open = null; $('#anr-detail').innerHTML = ''; }
    else if ('fill' in t.dataset) fillFromEmail($('#anr-from-email'));
    else if (t.closest('[data-import]')) { const r = await api('/api/stage/import-showcase', { method: 'POST', body: {} }); await load(); draw(); alert(`${r.added} showcase act(s) added.`); }
    else if (t.dataset.write) {
      if (!confirm('Write their page text again? The story you see now is replaced (you can still edit it after).')) return;
      t.disabled = true; t.textContent = '✨ Writing… (about 20 seconds)';
      try { await act(t.dataset.write, { action: 'write' }); } finally { t.disabled = false; }
    }
    else if (t.dataset.played) await act(open, { action: 'played', what: t.dataset.played, on: Boolean(t.dataset.on) });
    else if ('offer' in t.dataset) { if (t.dataset.offer !== 'accepted' || confirm('Mark that they accepted TAM’s offer? If they’ve reached the target, the fan who started the page is emailed their free VIP ticket.')) await act(open, { action: 'offer', state: t.dataset.offer }); }
    else if ('setTarget' in t.dataset) await act(open, { action: 'target', target: Number($('[data-target]').value) });
    else if (t.dataset.act) {
      e.preventDefault();
      const f = t.closest('form');
      const verb = { approve: 'put their page live', sendBack: 'send it back', advance: 'move them up (they’ll get an email)', back: 'move them back', pause: 'pause them', decline: 'mark them “not for now”', restore: 'put them back on the path' }[t.dataset.act];
      if (!confirm(`Sure you want to ${verb}?`)) return;
      await act(f.dataset.id, { action: t.dataset.act, message: f.message.value, email: f.email.checked });
    }
  } catch (err) { alert(err.message); }
});
root.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'anr-from-email') {
    const err = f.querySelector('.err'), btn = f.querySelector('[type=submit]');
    const lines = (v) => v.split(/\s+/).map((x) => x.trim()).filter((x) => /^https?:\/\//.test(x));
    try {
      btn.disabled = true; err.textContent = 'Making their page…';
      const r = await api('/api/stage/invite', { method: 'POST', body: {
        act: f.act.value, name: f.name.value, email: f.email.value, plays: f.plays.value, from: f.from.value, bio: f.bio.value,
        videos: lines(f.videos.value), links: lines(f.links.value), photo: await readPhoto(f.photo.files[0]), epk: await readEpk(f.epk.files[0]), epkName: f.epk.files[0] ? f.epk.files[0].name : '', epkPublic: f.epkPublic.checked, age: f.age.value,
        live: f.live.checked, send: f.send.checked, note: f.note.value, source: 'Email to TAM',
      } });
      await load(); tab = r.artist.status === 'live' ? 'path' : 'draft'; draw(); detail(r.artist.id);
    } catch (x) { err.textContent = x.message; btn.disabled = false; }
    return;
  }
  try {
    if (f.classList.contains('anr-rate')) await act(f.dataset.id, { action: 'rate', ratings: Object.fromEntries(Object.keys(D.ratings).map((k) => [k, Number(f[k].value)])) });
    if (f.classList.contains('anr-note')) await act(f.dataset.id, { action: 'note', note: f.note.value });
    if (f.classList.contains('anr-edit')) await act(f.dataset.id, { action: 'edit', act: f.act.value, plays: f.plays.value, from: f.from.value, bio: f.bio.value });
  } catch (err) { alert(err.message); }
});

start();
