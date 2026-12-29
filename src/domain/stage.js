// The TAM Stage: TAM's A&R, as a game everyone can play.
//
// Every request to play at TAM (a Showcase Night call-out, the musician
// enquiry form, Ask TAM, or the application at /stage/apply, where they
// choose Open Mic, Junior & Youth Open Mic, Showcase Night, Friday Night Live, Festivals or propose a
// show, and tell us about their crowd and their story) becomes an artist with their own
// microverse: a page they build and vet themselves against a checklist,
// that staff approve before it goes public. The microverse shows the path to
// a festival spot as six planets: Signal → Orbit → Open Night → Showcase →
// Headline → Festival, with the goals for the next one.
//
// Applying through the form gives them a basic page straight away. Adults'
// pages can be shared at once (not listed on /stage until TAM reviews them),
// so fans can pledge to see them live: a pledge is someone saying they'll buy
// a ticket. Pledges count five times a boost on the path, and the artist and
// their fans can make a poster or a card to share it.
//
// Fans discover acts on /stage and boost them (TAM Club members earn a
// point, and a scout bonus when an act they backed moves up). Staff rate
// acts in /stage/manage; the board blends ratings, fan signals, the page and
// momentum into a score and suggests the next step, with its reasons.
// Moving an act up or down is always a staff decision.

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fail, send, readJson, text, email as cleanEmail, newId, rateLimiter } from '../lib/http.js';
import { clubShell, clubButton } from '../services/mailer.js';
import { escape as e } from '../views/html.js';
import { londonToday } from '../lib/content.js';
import { VIBES } from './showcases.js';
import { fansOnly, isMusic, extras } from '../services/artist-writer.js';
import { findMedia, PHOTO_KB } from '../services/artist-media.js';
import { postOf, POST_HELP, saveVideo, saveImage as savePhoto, dropUpload } from '../lib/media-posts.js';

export const STAGES = [
  { id: 'signal', name: 'Signal', planet: 'Your first signal', blurb: 'You’ve asked to play. Build your page and send it for review.' },
  { id: 'orbit', name: 'Orbit', planet: 'In orbit', blurb: 'Your page is live. Fans can find you and boost you.' },
  { id: 'open', name: 'Open Night', planet: 'Open Night', blurb: 'Play one of TAM’s open nights: the open mic, Singers Club, the Blues Jam or JOM.' },
  { id: 'showcase', name: 'Showcase', planet: 'Showcase Night', blurb: 'A full set at the Showcase Night × TAM.' },
  { id: 'headline', name: 'Headline', planet: 'Your own TAM night', blurb: 'Your own night, or a main support, at TAM.' },
  { id: 'festival', name: 'Festival', planet: 'A festival stage', blurb: 'A spot at a TAM festival, like The Best Christmas Ever.' },
];
// What an act can apply for (one or more).
export const PATHWAYS = {
  openmic: { name: 'Open Mic', blurb: 'A few songs at TAM Open Mic, The Original Singers Club or the Blues Jam: the quickest way onto a TAM stage.' },
  jom: { name: 'Junior & Youth Open Mic', blurb: 'JOM with JOM Youth Music: a stage for young musicians under 18. A parent or guardian applies with them.' },
  showcase: { name: 'Showcase Night', blurb: 'A full set at the Showcase Night × TAM, to a listening crowd.' },
  friday: { name: 'Friday Night Live', blurb: 'A Friday night slot with Friday Night Live.' },
  festival: { name: 'Festivals', blurb: 'A spot at a TAM festival, like The Best Christmas Ever.' },
  show: { name: 'Propose a show', blurb: 'Your own night at TAM: your idea and your crowd, our stage.' },
};
export const PLEDGE_WEIGHT = 5; // a pledged fan counts as five boosts on the path
export const RATINGS = { music: 'Musicianship', presence: 'Stage presence', original: 'Originality', draw: 'Brings a crowd', ready: 'Ready and reliable' };
const DAY = 86400000;
const COOKIE = 'tam_stage';

// What it takes to reach each stage (shown to the artist and to staff). Staff still decide.
function goals(a, s) {
  const r = s.rating;
  const g = {
    orbit: [['Your page is complete', s.page >= 1], ['TAM has reviewed it', a.status === 'live']],
    open: [['Booked or played a TAM open night', Boolean(a.played && a.played.open)], [sup(25), s.support >= 25, s.support / 25]],
    showcase: [['Played a TAM open night', Boolean(a.played && a.played.open)], [sup(100), s.support >= 100, s.support / 100], ['A&R rating 3.5 or more', r.avg >= 3.5, r.avg / 3.5]],
    headline: [['Played a Showcase Night', Boolean(a.played && a.played.showcase)], [sup(300), s.support >= 300, s.support / 300], ['A&R rating 4 or more', r.avg >= 4, r.avg / 4], ['Brings a crowd: 3.5 or more', (r.by.draw || 0) >= 3.5, (r.by.draw || 0) / 3.5]],
    festival: [['Headlined or supported at TAM', Boolean(a.played && a.played.headline)], [sup(600), s.support >= 600, s.support / 600], ['A&R rating 4.2 or more', r.avg >= 4.2, r.avg / 4.2], ['Ready and reliable: 4 or more', (r.by.ready || 0) >= 4, (r.by.ready || 0) / 4]],
  };
  return g[STAGES[a.stage + 1] ? STAGES[a.stage + 1].id : ''] || [];
}

const sup = (n) => `${n} support: a pledged fan is ${PLEDGE_WEIGHT}, a boost is 1`;
const num = (v) => { const n = parseInt(String(v ?? '').replace(/[^\d]/g, ''), 10); return Number.isFinite(n) ? Math.min(n, 100000000) : null; };
const slugOf = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'artist';
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const token = () => crypto.randomBytes(24).toString('base64url');
const ytId = (u) => (/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/.exec(String(u || '')) || [])[1] || '';
const cleanLinks = (v) => (Array.isArray(v) ? v : String(v || '').split(/[\n,]+/)).map((x) => String(x).trim()).filter((x) => /^https:\/\/[^\s<>"]+$/.test(x)).slice(0, 8);

export function stageDomain(ctx) {
  const { db, save, cfg } = ctx;
  for (const k of ['arArtists', 'arBoosts', 'arLinks', 'arSessions', 'arPledges']) if (!Array.isArray(db[k])) db[k] = [];
  const iso = (t = ctx.now()) => new Date(t).toISOString();
  const today = () => londonToday(new Date(ctx.now()));
  const site = () => cfg.siteUrl;
  const linkLimited = rateLimiter({ max: 8 });
  const boostLimited = rateLimiter({ max: 40 });
  const pledgeLimited = rateLimiter({ max: 20 });
  // public: live, or an adult's new page they can share while TAM reviews it (not listed on /stage)
  const isPublic = (a) => Boolean(a) && (a.status === 'live' || (a.shareable && ['draft', 'review'].includes(a.status)));

  const bySlug = (slug) => db.arArtists.find((a) => a.slug === slug);
  const byEmail = (mail) => db.arArtists.find((a) => a.email === mail && !a.jom); // a JOM act's profile belongs to its JOM page, not to an email
  const RESERVED = new Set(['apply', 'in', 'me', 'manage', 'start', 'pledge']);
  const uniqueSlug = (name) => { const b = RESERVED.has(slugOf(name)) ? `${slugOf(name)}-act` : slugOf(name); let s = b, i = 2; while (bySlug(s)) s = `${b}-${i++}`; return s; };

  // ---------- festival line-ups: every artist on a TAM festival stage gets a microverse ----------
  // Made from their artist profile (content/artists.json) when the site starts, live at the Festival planet.
  // Until the artist claims it, the page follows their profile; nothing about schools or colleges goes on it.
  const byFestival = (slug) => db.arArtists.find((a) => a.festivalArtist === slug);
  const SCHOOLING = /\b(school|college|universit|academy|conservatoire)/i;
  const bioFrom = (p) => (p.bio || []).map((para) => para.split(/(?<=[.!?…])\s+/).filter((x) => !SCHOOLING.test(x)).join(' ')).filter(Boolean).join('\n\n').slice(0, 1500);
  function seedFestivalArtists() {
    const c = ctx.content;
    if (!c || !c.nights) return 0;
    const played = new Map(); // artist → their first festival night
    for (const n of c.nights) {
      if (!n.festival) continue;
      for (const s of n.artists || []) if (!played.has(s) || n.date < played.get(s)) played.set(s, n.date);
    }
    let changed = 0;
    for (const [slug, date] of played) {
      const p = c.artistBy.get(slug);
      if (!p) continue;
      const fields = {
        act: p.name, plays: p.role || '', bio: bioFrom(p), photo: /^\/img\//.test(p.photo || '') ? p.photo : '',
        links: (p.links || []).map((l) => l.url || l).filter((u) => /^https:\/\//.test(u)).slice(0, 8),
        // their live video up top, and more videos as posts (from their Linktree / YouTube, Sieng 29 Nov)
        youtube: ((postOf(p.youtube || '') || {}).videoId) || '',
        age: p.young ? 'under18' : '', // a young artist: their page never shows an age or a school, and the invite goes to a parent or guardian
        posts: (p.videos || []).map((v) => ({ ...(postOf(v.url || v) || {}), caption: text(v.caption || '', 200) })).filter((x) => x.kind)
          .slice(0, 24).map((x) => ({ id: `S-${x.videoId || x.postId || x.href}`.slice(0, 40), ...x, at: '' })),
      };
      let a = byFestival(slug);
      if (!a) {
        a = {
          id: newId('AR', 6), slug: bySlug(slug) ? uniqueSlug(p.name) : slug, email: '', name: '', from: '', youtube: '', vibe: 'stage', ownWork: true,
          status: 'live', stage: STAGES.findIndex((x) => x.id === 'festival'), source: 'festival', festivalArtist: slug, createdAt: iso(), updatedAt: iso(),
          views: {}, shares: 0, ratings: {}, notes: [], played: { festival: date }, decisions: [{ at: iso(), by: 'TAM', action: 'festival', from: 0, to: 5, message: '' }],
          ...fields,
        };
        db.arArtists.push(a);
        changed++;
      } else if (!a.email && !a.ownerEdited && Object.keys(fields).some((k) => JSON.stringify(a[k]) !== JSON.stringify(fields[k]))) {
        Object.assign(a, fields, { updatedAt: iso() }); // still unclaimed: keep it in step with the profile
        changed++;
      }
    }
    if (changed) save();
    return changed;
  }
  seedFestivalArtists();
  // the microverse a short name (molly.tam.tv) points to
  const shortHref = (short) => {
    const slug = ctx.content && ctx.content.shortBy && ctx.content.shortBy.get(short);
    const a = slug && (byFestival(slug) || bySlug(slug));
    return a && isPublic(a) ? `/stage/${a.slug}` : slug ? `/artists/${slug}` : null;
  };

  // ---------- signals and the score ----------
  function stats(a) {
    const boosts = db.arBoosts.filter((b) => b.a === a.id);
    const pl = db.arPledges.filter((p) => p.a === a.id && p.verified !== false); // a pledge counts once its email is confirmed
    // a JOM act's pledges to see them at The Best Christmas Ever (made on their JOM page) count here too
    const christmas = a.jom && a.jomSlug ? (db.jomPledges || []).filter((p) => p.act === a.jomSlug).reduce((t, p) => t + p.n, 0) : 0;
    const pledged = pl.reduce((t, p) => t + p.n, 0) + christmas;
    const recent = boosts.filter((b) => Date.parse(b.at) > ctx.now() - 14 * DAY).length;
    const before = boosts.filter((b) => Date.parse(b.at) <= ctx.now() - 14 * DAY && Date.parse(b.at) > ctx.now() - 28 * DAY).length;
    const raters = Object.values(a.ratings || {});
    const by = {};
    for (const k of Object.keys(RATINGS)) { const v = raters.map((x) => x[k]).filter(Number.isFinite); by[k] = v.length ? v.reduce((t, x) => t + x, 0) / v.length : 0; }
    const filled = Object.values(by).filter(Boolean);
    const avg = filled.length ? filled.reduce((t, x) => t + x, 0) / filled.length : 0;
    const checks = pageChecks(a);
    const page = checks.filter((c) => c.done).length / checks.length;
    return { boosts: boosts.length, pledged, christmas, pledgers: pl.length, support: boosts.length + pledged * PLEDGE_WEIGHT, recent, momentum: recent - before, views: Object.values(a.views || {}).reduce((t, x) => t + x, 0), shares: a.shares || 0,
      rating: { avg: Math.round(avg * 10) / 10, by, raters: raters.length }, page };
  }
  // 0–100: what the A&R board sorts by. Ratings count most; fans next; then momentum and the page.
  function score(a, s = stats(a)) {
    const live = db.arArtists.filter((x) => x.status === 'live');
    const most = Math.max(25, ...live.map((x) => db.arBoosts.filter((b) => b.a === x.id).length + stats(x).pledged * PLEDGE_WEIGHT));
    const fan = Math.min(1, s.support / most);
    const mom = Math.max(0, Math.min(1, (s.recent + Math.max(0, s.momentum)) / 20));
    return Math.round(s.rating.avg / 5 * 50 + fan * 25 + mom * 15 + s.page * 10);
  }

  // The artist's own checklist: they vet their page before sending it in.
  function pageChecks(a) {
    return [
      { id: 'photo', label: 'A photo of you or the band', done: Boolean(a.photo), xp: 10 },
      { id: 'act', label: 'Your act’s name', done: Boolean(a.act), xp: 5 },
      { id: 'plays', label: 'What you play, in a line', done: Boolean(a.plays), xp: 5 },
      { id: 'bio', label: 'Your story (80 words is plenty)', done: String(a.bio || '').length >= 80, xp: 10 },
      { id: 'links', label: 'At least one link to your music', done: (a.links || []).length >= 1, xp: 10 },
      { id: 'video', label: 'A YouTube video of you playing live', done: Boolean(a.youtube), xp: 15 },
      { id: 'vibe', label: 'Your page’s vibe', done: Boolean(a.vibe), xp: 5 },
      { id: 'own', label: 'Everything here is yours to share, and you’re 18+ or have a parent’s OK', done: Boolean(a.ownWork), xp: 5 },
    ];
  }
  // XP: the page, fans, and what TAM has seen. A number to watch go up.
  // Speed-ups on the path: things they can do now, beyond the checklist.
  function boosters(a, s) {
    return [
      { id: 'posts', label: 'Add 3 posts: clips, photos, your socials', done: (a.posts || []).length >= 3, xp: 30 },
      { id: 'poster', label: 'Make your poster or card and share it', done: (a.posters || 0) + (a.shares || 0) > 0, xp: 20 },
      { id: 'pledge5', label: 'Your first 5 pledged fans', done: s.pledged >= 5, xp: 50, part: s.pledged / 5 },
      { id: 'pledge25', label: '25 pledged fans: that’s a crowd', done: s.pledged >= 25, xp: 100, part: s.pledged / 25 },
      { id: 'pledge60', label: '60 pledged fans: a headline crowd', done: s.pledged >= 60, xp: 200, part: s.pledged / 60 },
    ].map((b) => ({ ...b, part: b.done ? 1 : Math.max(0, Math.min(0.99, b.part || 0)) }));
  }
  function xpOf(a, s) {
    const page = pageChecks(a).filter((c) => c.done).reduce((t, c) => t + c.xp, 0);
    const more = boosters(a, s).filter((b) => b.done).reduce((t, b) => t + b.xp, 0);
    return page + more + s.boosts * 2 + s.pledged * 10 + Math.min(100, Math.floor(s.views / 5)) + a.stage * 100 + Math.round(s.rating.avg * 20);
  }

  function suggest(a, s = stats(a)) {
    if (a.status === 'review') return { action: 'review', text: 'Waiting for review: check the page and put it live, or send it back with a note.' };
    if (a.status !== 'live') return { action: 'none', text: a.status === 'draft' ? 'Still building their page.' : 'Not on the path right now.' };
    const g = goals(a, s);
    const next = STAGES[a.stage + 1];
    if (!next) return { action: 'none', text: 'At the top: a festival act.' };
    const missing = g.filter((x) => !x[1]).map((x) => x[0]);
    if (!s.rating.raters) return { action: 'rate', text: 'Nobody at TAM has rated them yet. Watch a video or catch them live, then rate them.' };
    if (!missing.length) return { action: 'advance', to: next.id, text: `Ready for ${next.name}: every goal is met. Book them and move them up.` };
    const lastSeen = Math.max(Date.parse(a.updatedAt || a.createdAt), ...db.arBoosts.filter((b) => b.a === a.id).map((b) => Date.parse(b.at)));
    if (lastSeen < ctx.now() - 30 * DAY) return { action: 'nudge', text: 'Quiet for a month: no boosts or page changes. Worth a nudge.' };
    return { action: 'wait', text: `On the way to ${next.name}. Still to do: ${missing.join('; ')}.` };
  }

  // ---------- from the audience (Vivian, 25 Nov) ----------
  // An act that played a Showcase Night: the photos and messages the audience sent them on the night,
  // on their microverse. The act can hide the whole section, or any one photo or message.
  function showcaseOf(a) {
    const date = a.played && a.played.showcase;
    if (!date || !ctx.showcase || !ctx.showcase.audience) return null;
    if (a.showcaseSlug) return { date, slug: a.showcaseSlug };
    const name = String(a.act || '').trim().toLowerCase();
    const x = ((db.showcases || {})[date] || {}).acts || [];
    const hit = x.find((y) => y && y.name && y.name.trim().toLowerCase() === name);
    return hit && hit.slug ? { date, slug: hit.slug } : null;
  }
  function audienceOf(a, { all = false } = {}) {
    const sc = showcaseOf(a);
    if (!sc) return null;
    const { notes, photos } = ctx.showcase.audience(sc.date, sc.slug);
    const hidden = new Set(a.audienceHidden || []);
    const mark = (x) => ({ ...x, hidden: hidden.has(x.id) });
    const keep = (x) => all || !hidden.has(x.id);
    const out = { date: sc.date, on: a.audience !== false, photos: photos.map(mark).filter(keep).reverse(), notes: notes.map(mark).filter(keep).reverse() };
    return out.photos.length || out.notes.length ? out : null;
  }

  // ---------- views ----------
  function publicView(a) {
    const s = stats(a);
    return {
      slug: a.slug, act: a.act || a.name, plays: a.plays, from: a.from, bio: a.bio, links: a.links || [],
      highlights: a.highlights || [], quote: a.quote && a.quote.text ? a.quote : null,
      music: [...new Set([...(a.music || []), ...(a.links || []).filter(isMusic)])], bandcamp: a.bandcamp || null, epk: a.epk && a.epkPublic ? a.epk.url : '', youtube: a.youtube, photo: a.photo, vibe: a.vibe || 'stage',
      stage: a.stage, stageName: STAGES[a.stage].name, boosts: s.boosts, pledged: s.pledged, christmas: s.christmas, support: s.support, xp: xpOf(a, s), live: a.status === 'live',
      paths: (a.paths || []).filter((k) => PATHWAYS[k]).map((k) => PATHWAYS[k].name),
      goals: goals(a, s).map(([label, done, part]) => ({ label, done, part: done ? 1 : Math.max(0, Math.min(0.99, part || 0)) })),
      backers: backers(a), href: `/stage/${a.slug}`, posts: (a.posts || []).slice().reverse(),
      jom: a.jom ? { slug: a.jomSlug, group: a.plays } : null,
      audience: a.audience === false ? null : audienceOf(a),
      gig: gigOf(a), festival: Boolean(a.festivalArtist), shortUrl: shortUrlOf(a),
      fan: a.fan ? { by: String((a.founder && a.founder.name) || '').trim().split(/\s+/)[0] || 'a fan', why: a.fanWhy || '', target: a.target || FAN_TARGET(), instagram: a.instagram || '', offer: (a.offer && a.offer.state) || '', claimed: Boolean(a.email), vip: Boolean(a.founder && a.founder.vip) } : null,
    };
  }
  // their personal address for posters and socials: molly.tam.tv (Sieng, 29 Nov)
  function shortUrlOf(a) {
    const p = a.festivalArtist && ctx.content && ctx.content.artistBy.get(a.festivalArtist);
    return p && p.short ? `https://${p.short}.${cfg.shortDomain || 'tam.tv'}` : '';
  }
  // a festival act's next TAM festival night: the key feature of their page (Sieng, 29 Nov)
  function gigOf(a) {
    if (!a.festivalArtist || !ctx.content || !ctx.content.nights) return null;
    const n = ctx.content.nights.filter((x) => x.festival && (x.artists || []).includes(a.festivalArtist) && x.date >= today()).sort((x, y) => x.date.localeCompare(y.date))[0];
    if (!n) return null;
    const f = ctx.content.festivalBy && ctx.content.festivalBy.get(n.festival);
    const p = ctx.content.artistBy.get(a.festivalArtist) || {};
    const href = n.page ? `${n.page}${p.invite ? `${n.page.includes('?') ? '&' : '?'}via=${encodeURIComponent(p.invite)}` : ''}` : `/events/${n.slug}`;
    return { date: n.date, weekday: n.weekday, day: n.day, month: n.month, doors: n.doors || '', title: n.title, label: n.label || '', festival: f ? f.name : '', href };
  }
  const progress = (v) => (v.goals.length ? v.goals.reduce((t, g) => t + g.part, 0) / v.goals.length : 1);
  function backers(a) {
    const seen = new Set(), out = [];
    for (const b of db.arBoosts.filter((x) => x.a === a.id && x.m)) {
      if (seen.has(b.m)) continue;
      seen.add(b.m);
      const m = db.members.find((x) => x.id === b.m);
      const first = m && String(m.name || '').trim().split(/\s+/)[0];
      if (first) out.push(first);
      if (out.length >= 12) break;
    }
    return out;
  }
  function ownerView(a) {
    const s = stats(a);
    return { ...publicView(a), name: a.name, email: a.email, status: a.status, ownWork: Boolean(a.ownWork), checks: pageChecks(a), boosters: boosters(a, s), shareable: isPublic(a), stillPlay: a.stillPlay || null,
      canSubmit: a.status === 'draft' && pageChecks(a).every((c) => c.done), views: s.views, shares: s.shares, vibes: VIBES,
      audienceAll: audienceOf(a, { all: true }),
      messages: (a.decisions || []).filter((d) => d.message).map((d) => ({ at: d.at, message: d.message })).reverse(), shareUrl: `${site()}/stage/${a.slug}`,
      // the other pages this person looks after (Hugh Baker: his own page and Baker's Dozen's), and nothing else
      others: a.email ? db.arArtists.filter((x) => x.id !== a.id && x.email === a.email && !x.jom).map((x) => ({ slug: x.slug, act: x.act || x.name })) : [] };
  }
  // A PDF from the team (an act's EPK), saved under an unguessable name.
  async function savePdf(dataUrl, name) {
    const m = /^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) throw fail(400, 'The EPK must be a PDF.');
    const buf = Buffer.from(m[1], 'base64');
    if (buf.subarray(0, 4).toString() !== '%PDF') throw fail(400, 'That file isn’t a PDF we can read.');
    if (buf.length > 10 * 1024 * 1024) throw fail(400, 'The EPK must be under 10MB.');
    const file = `${name.replace(/[^A-Za-z0-9_-]/g, '')}-${crypto.randomBytes(12).toString('hex')}.pdf`;
    await fs.writeFile(path.join(ctx.uploadsDir, file), buf);
    return `/uploads/${file}`;
  }

  // Write the page from the act's EPK and what they sent (Vivian, 27 Dec: a page made from Sara's details and EPK
  // "contains no information"; 29 Dec: "make good use of it, including their bio, photos, music, videos, social links").
  // The story, what they play and where from, highlights, a press quote, their music and videos, and a photo if
  // there's none. What the artist or the team typed stays; redo: replace the story and highlights too.
  async function fromEpk(a, { notes = '', redo = false } = {}) {
    const w = ctx.artistWriter;
    if (!w || !w.enabled()) return false;
    let pdf = null;
    if (a.epk && /^\/uploads\/[\w.-]+\.pdf$/.test(a.epk.url)) pdf = await fs.readFile(path.join(ctx.uploadsDir, path.basename(a.epk.url))).catch(() => null);
    const app = (a.applications || []).at(-1) || {};
    const st = app.story || {}, dr = app.draw || {};
    const sent = [a.message, st.hook, st.now, dr.lastGig && `Last gig: ${dr.lastGig}`, dr.biggest && `Biggest show: ${dr.biggest}`,
      app.release && `New ${app.release.kind}${app.release.title ? ` "${app.release.title}"` : ''}${app.release.date ? ` out ${app.release.date}` : ''}`].filter(Boolean).join('\n');
    if (!pdf && !a.bio && !sent && !(a.links || []).length) return false;
    const d0 = await w.draft({ pdf, act: a.act, plays: a.plays, from: a.from, bio: a.bio, notes, links: a.links || [], sent });
    // made safe again here, whatever wrote it: no venue pitches, contacts, ages or schools on a public page
    const d = { ...d0, bio: fansOnly(d0.bio, { schools: true }).slice(0, 1500), ...extras(d0) };
    // a kit or email that says the act is young: no photo from the web
    const youngKit = YOUNG.test(`${d0.bio || ''}\n${sent}\n${(d0.highlights || []).join('\n')}`);
    if (d.bio && (redo || !a.bio || (a.bio.length < 80 && a.bioBy !== 'artist'))) a.bio = d.bio;
    if (d.plays && !a.plays) a.plays = d.plays;
    if (d.from && !a.from) a.from = d.from;
    const hl = Array.isArray(d.highlights) ? d.highlights : [];
    if (hl.length && (redo || !(a.highlights || []).length)) a.highlights = hl.slice(0, 4);
    if (d.quote && d.quote.text && (redo || !a.quote)) a.quote = { text: d.quote.text, source: d.quote.source };
    const music = (Array.isArray(d.music) ? d.music : []).filter(isMusic);
    a.music = [...new Set([...(a.music || []), ...music])].slice(0, 6);
    // their links: theirs first, then what the kit adds (music before socials), up to 8
    a.links = cleanLinks([...new Set([...(a.links || []), ...music, ...(d.links || [])])]);
    addVideos(a, [...(Array.isArray(d.videos) ? d.videos : []), ...(a.links || [])]);
    await findPhoto(a, d.photos, { young: youngKit }).catch((err) => console.warn(`Stage photo ${a.id}: ${err.message}`));
    a.written = { at: iso(), from: pdf ? 'epk' : 'notes' };
    return true;
  }
  // videos from an email or press kit: the first YouTube video up top, the rest as posts on the page
  function addVideos(a, list) {
    const vids = list.map((v) => { try { return postOf(text(v, 400)); } catch { return null; } }).filter((x) => x && ['youtube', 'vimeo'].includes(x.kind));
    if (!a.youtube) { const v = vids.find((x) => x.kind === 'youtube'); if (v) a.youtube = v.videoId; }
    const have = new Set((a.posts || []).map((x) => x.videoId || x.postId || x.href));
    for (const x of vids) {
      if (x.videoId === a.youtube || have.has(x.videoId) || (a.posts || []).length >= 24) continue;
      have.add(x.videoId);
      a.posts = (a.posts || []).concat({ id: newId('P', 6), ...x, caption: '', at: iso() });
    }
  }
  // Young acts (under 18, JOM, or what they sent says so) never get a photo fetched from the web.
  const YOUNG = /\b(under[- ]?18|junior|jom|\d{1,2}[- ]years?[- ]old|aged \d{1,2}|my (son|daughter|child|kids?)|parent|guardian)\b/i;
  const isYoung = (a) => Boolean(a.jom) || a.age === 'under18' || (a.paths || []).includes('jom') || YOUNG.test(`${a.message || ''}\n${a.bio || ''}\n${a.plays || ''}`);
  // a photo when there's none (from the kit, their Spotify, Bandcamp or website, or their video), and Bandcamp's player
  async function findPhoto(a, kit = [], { young = false } = {}) {
    const photo = !a.photo && !young && !isYoung(a);
    const links = [...new Set([...(a.music || []), ...(a.links || [])])];
    if (!photo && (a.bandcamp || !links.some((l) => /bandcamp\.com/i.test(l)))) return;
    const found = await findMedia(ctx.webFetch, { kit, links, youtube: a.youtube, photo });
    if (found.bandcamp && !a.bandcamp) a.bandcamp = found.bandcamp;
    if (found.photo && !a.photo && !isYoung(a)) {
      const ext = found.photo.type;
      a.photo = await ctx.saveImage(`data:image/${ext};base64,${found.photo.body.toString('base64')}`, `stage-${a.id}-${crypto.randomBytes(6).toString('hex')}`, { what: 'Photos', maxKB: PHOTO_KB });
      a.photoFrom = found.photo.from;
    }
  }
  // Pages made from a request to play are written in the background, so nobody waits; tests wait with settled().
  const pending = new Set();
  function writeLater(a, opts) {
    const p = fromEpk(a, opts).then((done) => (done ? save() : null)).catch((err) => console.warn(`Stage writer ${a.id}: ${err.message}`));
    pending.add(p);
    p.finally(() => pending.delete(p));
    return p;
  }
  const settled = async () => { while (pending.size) await Promise.all([...pending]); };

  function staffView(a) {
    const s = stats(a);
    return { ...ownerView(a), id: a.id, source: a.source, createdAt: a.createdAt, submittedAt: a.submittedAt, score: score(a, s), stats: s,
      suggest: suggest(a, s), ratings: a.ratings || {}, notes: a.notes || [], decisions: a.decisions || [], played: a.played || {}, circuit: a.circuit || '',
      applications: a.applications || [], epk: a.epk ? { ...a.epk, public: Boolean(a.epkPublic) } : null, age: a.age || '', invitedAt: a.invitedAt || '', enquiry: a.enquiry || '', stillPlay: a.stillPlay || null,
      founder: a.founder ? { name: a.founder.name, email: a.founder.email, verified: Boolean(a.founder.verified), vip: a.founder.vip || '' } : null, targetHitAt: a.targetHitAt || '',
      photoFrom: a.photoFrom || '', written: a.written || null };
  }

  // ---------- applying (from any play request) ----------
  // The application form's answers: what they want to play, whether they can
  // sell tickets, and the story that will travel on social media.
  function applicationOf(input) {
    const paths = (Array.isArray(input.paths) ? input.paths : []).filter((k) => PATHWAYS[k]);
    const d = input.draw || {}, st = input.story || {}, sh = input.show || {}, rl = input.release || {};
    const app = {
      at: iso(), paths,
      draw: { instagram: num(d.instagram), tiktok: num(d.tiktok), spotify: num(d.spotify), youtube: num(d.youtube), mailing: num(d.mailing), bring: num(d.bring),
        lastGig: text(d.lastGig, 200), biggest: text(d.biggest, 200), sold: ['yes', 'some', 'no'].includes(d.sold) ? d.sold : '' },
      story: { hook: text(st.hook, 200), now: text(st.now, 400), filmed: st.filmed === true },
      // new music on the way, for joint release nights at TAM (Vivian, 18 Dec)
      release: ['single', 'ep', 'album'].includes(rl.kind) ? { kind: rl.kind, title: text(rl.title, 120), date: (/^\d{4}-(0[1-9]|1[0-2])(-\d{2})?$/.exec(String(rl.date || '').trim()) || [''])[0].slice(0, 7), night: rl.night === true } : null,
      show: paths.includes('show') ? { title: text(sh.title, 100), idea: text(sh.idea, 1200), when: text(sh.when, 120), crowd: num(sh.crowd), price: text(sh.price, 40) } : null,
    };
    if (paths.includes('show') && !app.show.idea) throw fail(400, 'Tell us your idea for the show.');
    return app;
  }

  async function apply(input, source) {
    const mail = cleanEmail(input.email);
    if (!mail) throw fail(400, 'Add a valid email address.');
    const form = source === 'stage' && Array.isArray(input.paths);
    if (form && !input.paths.some((k) => PATHWAYS[k])) throw fail(400, 'Choose what you’d like to play.');
    if (form && !['18+', 'under18'].includes(input.age)) throw fail(400, 'Tell us if you’re 18 or over.');
    const application = form ? applicationOf(input) : null;
    let a = byEmail(mail);
    const created = !a;
    if (a && application) {
      // applying again (for another stage, say) adds to their application; it never changes their page
      a.applications = (a.applications || []).concat(application).slice(-10);
      a.paths = [...new Set([...(a.paths || []), ...application.paths])];
      a.updatedAt = iso();
    }
    if (!a) {
      const act = text(input.act || input.company, 80) || text(input.name, 80);
      if (!act) throw fail(400, 'Add your name or your act’s name.');
      a = {
        id: newId('AR', 6), slug: uniqueSlug(act), email: mail, name: text(input.name, 80), act, plays: text(input.plays || input.style, 120),
        from: '', bio: '', links: cleanLinks(input.links), youtube: ytId(input.youtube || (cleanLinks(input.links).find((l) => ytId(l)) || '')), photo: '', vibe: '',
        circuit: text(input.circuit, 120), message: text(input.message, 1200), status: 'draft', stage: 0, source: text(source, 40) || 'tam.tv',
        createdAt: iso(), updatedAt: iso(), views: {}, shares: 0, ratings: {}, notes: [], decisions: [], played: {},
      };
      if (application) {
        // the basic page, from the form: theirs to build on. An adult's can be shared at once.
        Object.assign(a, { from: text(input.from, 80), bio: text(input.about, 1500), applications: [application], paths: application.paths, age: input.age, shareable: input.age === '18+' });
        if (a.bio) a.bioBy = 'artist';
      }
      db.arArtists.push(a);
    }
    await save();
    // The application form: their link to the page. An enquiry (the musician form, Ask TAM): the invitation to update and share it.
    if (application || !created) await mailLink(a, created && application).catch((err) => console.warn(`Stage link ${a.id}: ${err.message}`));
    else await mailInvite(a).catch((err) => console.warn(`Stage invite ${a.id}: ${err.message}`));
    if (application) await tellTeam(a, application, created).catch((err) => console.warn(`Stage team email ${a.id}: ${err.message}`));
    // a new page starts full: written from what they sent (their story, links and videos), in the background
    if (created && ctx.artistWriter && ctx.artistWriter.enabled()) writeLater(a);
    return { a, created };
  }

  async function mailLink(a, fresh) {
    const t = token();
    db.arLinks = db.arLinks.filter((l) => Date.parse(l.expires) > ctx.now() && !l.usedAt);
    db.arLinks.push({ hash: hash(t), a: a.id, expires: iso(ctx.now() + 3 * DAY) });
    await save();
    if (!ctx.mail.enabled()) return;
    const url = `${site()}/stage/in?t=${t}`;
    const inner = `<h1 style="font-size:28px;margin:0 0 10px">Your TAM Stage page${a.act ? `: ${e(a.act)}` : ''}</h1>
      ${a.festivalArtist ? `<p>Here’s your link to update your <b>microverse</b> on the TAM Stage: your story, photos, video, links and posts. Your December show is the headline on it, and fans can pledge for your own headline show at TAM.</p>${clubButton('Update my page', url)}<p style="font-size:13px;color:#8a7f86">The link works once, for 3 days. Ask for a new one any time at ${e(site())}/stage/in.</p>` : `<p>Thanks for asking to play at TAM. Every act gets its own page on the TAM Stage: your <b>microverse</b>. It shows your music to TAM’s crowd and your path to a festival spot, planet by planet: Signal, Orbit, Open Night, Showcase, Headline, Festival.</p>
      ${fresh && a.shareable ? `<p>Your basic page is up already: <a href="${e(site())}/stage/${e(a.slug)}">${e(site())}/stage/${e(a.slug)}</a>. Share it, and make a poster for it, so friends, fans and family can <b>pledge to see you live</b>. Every pledge moves you along the path five times as fast as a boost.</p>` : ''}
      <p>Tap below to build it: add a photo, your story, your links and a live video, tick the checklist, and send it to us to review. The more you add, and the more pledges you get, the faster you move.</p>
      ${clubButton('Build my page', url)}<p style="font-size:13px;color:#8a7f86">The link works once, for 3 days. Ask for a new one any time at ${e(site())}/stage/in.</p>`}`;
    await ctx.mail.send({ to: a.email, subject: a.festivalArtist ? `Update your TAM page: ${a.act}` : 'Your TAM Stage page: build your microverse', html: clubShell(inner, { preheader: 'Your path to a festival spot at TAM starts here.' }), text: `Build your TAM Stage page: ${url}` });
  }
  // A new application from /stage/apply goes to the team's enquiries inbox, like other enquiries.
  async function tellTeam(a, app, created) {
    if (!cfg.enquiriesTo || !ctx.mail.enabled()) return;
    const names = app.paths.map((k) => PATHWAYS[k].name).join(', ');
    const d = app.draw || {};
    const nums = [['Instagram', d.instagram], ['TikTok', d.tiktok], ['Spotify monthly', d.spotify], ['YouTube', d.youtube], ['Mailing list', d.mailing], ['Could bring', d.bring]].filter(([, v]) => v != null);
    const rows = [['Act', a.act], ['Name', a.name], ['Email', a.email], ['Wants to play', names], ['Age', a.age === 'under18' ? 'someone is under 18' : '18+'], ['From', a.from],
      ['Crowd', nums.map(([k, v]) => `${k} ${v}`).join(' · ')], ['Last gig', d.lastGig], ['Biggest show', d.biggest], ['Sold tickets before', d.sold],
      ['Story in a line', (app.story || {}).hook], ['Happening now', (app.story || {}).now],
      ['New release', app.release ? [{ single: 'Single', ep: 'EP', album: 'Album' }[app.release.kind], app.release.title && `“${app.release.title}”`, app.release.date, app.release.night && 'would share a release night'].filter(Boolean).join(' · ') : ''], ['Show idea', app.show ? [app.show.title, app.show.idea, app.show.when].filter(Boolean).join(' · ') : '']].filter(([, v]) => v);
    await ctx.mail.send({
      to: cfg.enquiriesTo, replyTo: a.email,
      subject: `New application (Play at TAM): ${a.act} · ${names}${created ? '' : ' (applied again)'}`,
      html: `<h2>Play at TAM application</h2><table>${rows.map(([k, v]) => `<tr><td>${e(k)}</td><td><b>${e(v)}</b></td></tr>`).join('')}</table>
        <p>Their page: <a href="${e(site())}/stage/${e(a.slug)}">${e(site())}/stage/${e(a.slug)}</a>${a.shareable ? ' (shareable now, for pledges)' : ' (private until TAM checks it)'}</p>
        <p><a href="${e(site())}/stage/manage">Open the A&amp;R board</a></p>`,
      text: `${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${site()}/stage/${a.slug}\n${site()}/stage/manage`,
    });
  }

  // TAM made this page from the artist's enquiry: send them their page and a link to update it.
  async function mailInvite(a) {
    const t = token();
    db.arLinks = db.arLinks.filter((l) => Date.parse(l.expires) > ctx.now() && !l.usedAt);
    db.arLinks.push({ hash: hash(t), a: a.id, expires: iso(ctx.now() + 14 * DAY) });
    a.invitedAt = iso();
    await save();
    if (!ctx.mail.enabled()) return;
    const url = `${site()}/stage/in?t=${t}`, page = `${site()}/stage/${a.slug}`;
    const young = a.age === 'under18';
    // Why pledges work for the artist, not just for TAM (Vivian, 28 Dec: "they want to gauge number of audience before
    // putting in the time and effort for the show; this gives them a sense of financial rewards they can get from the
    // show, they will enjoy a full house atmosphere")
    const why = `<h2 style="font-size:20px;margin:22px 0 8px">Why pledges work for you</h2>
      <p><b>Know your crowd before you commit.</b> Fans pledge to come before a date is set, so you can see how many people want to be there before you put in the time and effort of a show.</p>
      <p><b>See what the night could earn.</b> Every pledge is a ticket someone has said they’ll buy, so you get a real sense of what your show could bring in before it’s booked.</p>
      <p><b>Play to a full room.</b> A night built on pledges starts with an audience that’s already said yes: the full-house atmosphere every artist wants.</p>`;
    const inner = `<h1 style="font-size:28px;margin:0 0 10px">Your TAM artist page is ready${a.act ? `: ${e(a.act)}` : ''}</h1>
      ${a.festivalArtist ? (() => { const g = gigOf(a); return `<p>${g ? `You’re playing <b>${e(g.title)}</b> at TAM on <b>${e(g.weekday)} ${g.day} ${e(g.month)}</b>, and we can’t wait. ` : ''}We’ve made you your own <b>microverse</b> on the TAM Stage: an artist page with your December show as the headline, and pledges from fans who want to see <b>your own headline show at TAM</b>. It’s yours to update and share.</p>`; })()
    : `<p>Thank you for getting in touch about playing at TAM. We’ve built your artist page on the <b>TAM Stage</b> from what you sent us, and it’s ready for you to make your own.</p>`}
      ${young ? `<p>Because the performer is under 18, the page stays private until TAM has checked it, and a parent or guardian looks after it. The <b>Junior &amp; Youth Open Mic</b> (with JOM Youth Music) is the usual first stage for young performers at TAM.</p>`
    : `${a.festivalArtist ? '' : why}<p><b>Share it</b> with fans, friends, family and the TAM community and ask them to <b>pledge to see you live</b>. You can make a poster or story card for it in one tap. (First, tick the box on your page to confirm everyone in the act is 18 or over: then the page can be shared.)</p>`}
      <p><b>Still keen to play?</b> Tap “Yes, we’d still love to play at TAM” on your page, and add anything we should know (dates, line-up, what you’d like to do).</p>
      <p><b>Update it</b> any time: add a photo, your story, links, a live video and your Instagram, TikTok or YouTube posts. The more you add, and the more pledges you get, the better we can plan your show.</p>
      ${clubButton('Open my page', url)}
      <p>As your pledges grow, TAM’s team will match you with the right show: an open night, a Showcase Night, Friday Night Live, your own night or a festival spot.</p>
      ${young ? '' : `<p style="font-size:14px">Your page: <a href="${e(page)}">${e(page)}</a></p>`}
      <p style="font-size:13px;color:#8a7f86"><b>Your sign-in button is valid for 14 days</b> and works once. When it expires, request a new one at ${e(site())}/stage/in with this email address.</p>`;
    await ctx.mail.send({ to: a.email, subject: `Your TAM artist page${a.act ? `: ${a.act}` : ''}`, html: clubShell(inner, { preheader: young ? 'Your page on the TAM Stage: update it, and a parent or guardian looks after it.' : 'Your page on the TAM Stage is ready. Share it, gather pledges, and see your crowd before you play.' }), text: `Your TAM artist page: ${url}${young ? '' : `\nShare: ${page}`}` });
  }

  // ---------- confirmed pledges ----------
  async function mailPledgeConfirm(a, to, n, t) {
    if (!ctx.mail.enabled()) return;
    const url = `${site()}/stage/pledge?t=${t}`;
    const what = a.fan ? `buy ${n === 1 ? 'a ticket' : `${n} tickets`} when ${e(a.act)} plays their own show at TAM` : `come and see ${e(a.act)} at TAM (${n === 1 ? 'one ticket' : `${n} tickets`})`;
    const inner = `<h1 style="font-size:28px;margin:0 0 10px">Confirm your pledge for ${e(a.act)}</h1>
      <p>You pledged to ${what}. Tap below to confirm it: only confirmed pledges count, so TAM knows the crowd is real.</p>
      ${clubButton('Confirm my pledge', url)}
      <p>We’ll email you when ${e(a.act)} is booked, and you’ll be first to hear when tickets go on sale. A pledge isn’t a payment: you buy your ticket when they’re on sale.</p>
      <p style="font-size:13px;color:#8a7f86">The button works for 7 days. Didn’t pledge? Ignore this email and nothing happens.</p>`;
    await ctx.mail.send({ to, subject: `Confirm your pledge: ${a.act} at TAM`, html: clubShell(inner, { preheader: 'One tap to confirm your pledge.' }), text: `Confirm your pledge for ${a.act}: ${url}` });
  }
  // the link in that email
  async function confirmPledge(t) {
    const p = db.arPledges.find((x) => x.hash && x.hash === hash(String(t || '')));
    const a = p && db.arArtists.find((x) => x.id === p.a);
    if (!p || !a) return null;
    if (p.verified === false && Date.parse(p.expires) < ctx.now()) return { a, expired: true };
    Object.assign(p, { verified: true, verifiedAt: p.verifiedAt || iso() });
    delete p.hash; delete p.expires;
    a.updatedAt = iso();
    await save();
    checkTarget(a);
    return { a, p };
  }

  // ---------- fan-started pages (Sieng, 29 Nov) ----------
  // Anyone can start a "pledge to see" page for an artist they love. One page per artist. The fan who starts
  // it confirms their email; if the artist reaches the pledge target and accepts TAM's offer to play, that
  // fan gets a free VIP ticket. The page is clearly the fans', not the artist's, until the artist claims it.
  const FAN_TARGET = () => Math.max(5, parseInt(cfg.fanPledgeTarget, 10) || 50);
  const igHandle = (v) => {
    const s0 = String(v || '').trim();
    const m = /instagram\.com\/([A-Za-z0-9._]{1,30})/i.exec(s0) || /^@?([A-Za-z0-9._]{1,30})$/.exec(s0);
    return m && !/^(p|reel|reels|explore|stories|accounts)$/i.test(m[1]) ? m[1].toLowerCase().replace(/\.$/, '') : '';
  };
  const igOf = (a) => { for (const l of a.links || []) { const h = igHandle(l); if (h && /instagram\.com/i.test(l)) return h; } return a.instagram || ''; };
  const existingFor = (name, handle) => db.arArtists.find((x) => !['declined'].includes(x.status) && ((handle && (x.instagram === handle || igOf(x) === handle)) || slugOf(x.act || x.name) === slugOf(name)));
  async function startFanPage(input) {
    const act = text(input.act, 80);
    if (!act) throw fail(400, 'Add the artist’s name.');
    const handle = igHandle(input.instagram);
    if (!handle) throw fail(400, 'Add the artist’s Instagram (their profile link or @name), so we know exactly who they are.');
    const mail = cleanEmail(input.email);
    if (!mail) throw fail(400, 'Add your email: you’ll confirm it before the page goes live.');
    if (input.adult !== true) throw fail(400, 'Tick the box to confirm the artist is 18 or over. (Young artists start at JOM: a parent or guardian applies with them.)');
    if (input.consent !== true) throw fail(400, 'Tick the box so we can email you about this page.');
    const why = text(input.why, 600);
    if (why.length < 20) throw fail(400, 'Tell people why they should see them live (a sentence or two).');
    const there = existingFor(act, handle);
    if (there) {
      const err = fail(409, `${there.act || there.name} already has a page on the TAM Stage. Pledge there instead!`);
      err.href = isPublic(there) ? `/stage/${there.slug}` : null;
      throw err;
    }
    const t = token();
    const a = {
      id: newId('AR', 6), slug: uniqueSlug(act), email: '', name: '', act, plays: text(input.plays, 120), from: text(input.from, 80), bio: '', instagram: handle,
      links: [`https://www.instagram.com/${handle}/`, ...cleanLinks(input.links)].slice(0, 8), youtube: ytId(input.youtube || ''), photo: '', vibe: 'stage',
      status: 'pending', stage: 1, source: 'fan', fan: true, fanWhy: why, target: FAN_TARGET(), offer: null,
      founder: { name: text(input.name, 40), email: mail, at: iso(), verified: false, hash: hash(t), expires: iso(ctx.now() + 2 * DAY) },
      createdAt: iso(), updatedAt: iso(), views: {}, shares: 0, ratings: {}, notes: [], decisions: [{ at: iso(), by: 'A fan', action: 'fan-start', from: 0, to: 1, message: '' }], played: {},
    };
    db.arArtists.push(a);
    await save();
    if (ctx.mail.enabled()) {
      const url = `${site()}/stage/start/confirm?t=${t}`;
      const inner = `<h1 style="font-size:28px;margin:0 0 10px">Confirm your page for ${e(act)}</h1>
        <p>Thanks for starting a pledge page for <b>${e(act)}</b> on the TAM Stage. Tap below to confirm your email and put it live: your own pledge counts as the first.</p>
        ${clubButton('Confirm and go live', url)}
        <p><b>Your reward:</b> if ${e(act)} reaches <b>${a.target} confirmed pledges</b> and accepts TAM’s offer to play, you get a <b>free VIP ticket</b> to the show, because you started it.</p>
        <p style="font-size:13px;color:#8a7f86">The button works for 48 hours. Didn’t start a page? Ignore this email and it won’t go live.</p>`;
      ctx.mail.send({ to: mail, subject: `Confirm your TAM page for ${act}`, html: clubShell(inner, { preheader: 'One tap and your pledge page is live.' }), text: `Confirm your TAM pledge page for ${act}: ${url}` })
        .catch((err) => console.warn(`Fan page confirm ${a.id}: ${err.message}`));
    }
    tellTeamFan(a);
    return a;
  }
  async function confirmFanPage(t) {
    const a = db.arArtists.find((x) => x.fan && x.founder && x.founder.hash && x.founder.hash === hash(String(t || '')));
    if (!a) return null;
    if (Date.parse(a.founder.expires) < ctx.now()) return { a, expired: true };
    Object.assign(a.founder, { verified: true, verifiedAt: iso() });
    delete a.founder.hash; delete a.founder.expires;
    if (a.status === 'pending') a.status = 'live';
    // the founder's own pledge, confirmed with the page
    if (!db.arPledges.some((p) => p.a === a.id && p.email === a.founder.email)) db.arPledges.push({ id: newId('PL', 6), a: a.id, email: a.founder.email, name: a.founder.name, n: 1, at: iso(), verified: true, verifiedAt: iso(), founder: true });
    a.updatedAt = iso();
    await save();
    return { a };
  }
  function tellTeamFan(a) {
    if (!ctx.mail.enabled()) return;
    for (const to of [...new Set([...(cfg.stageCc || []), cfg.enquiriesTo].filter(Boolean))]) {
      ctx.mail.send({ to, subject: `New fan pledge page: ${a.act}`, html: clubShell(`<h1 style="font-size:26px;margin:0 0 10px">A fan started a page for ${e(a.act)}</h1><p>Instagram: <a href="https://www.instagram.com/${e(a.instagram)}/">@${e(a.instagram)}</a></p><p>Why: ${e(a.fanWhy)}</p><p>It goes live when the fan confirms their email. Check it at ${e(site())}/stage/manage and pause it if it isn’t right.</p>`, { preheader: `A fan started a pledge page for ${a.act}.` }), text: `A fan started a TAM Stage page for ${a.act} (@${a.instagram}). Check it at ${site()}/stage/manage` })
        .catch((err) => console.warn(`Fan page team email ${a.id}: ${err.message}`));
    }
  }
  // reaching the target: tell the team once, so they can make the artist an offer
  function checkTarget(a) {
    if (!a.fan || a.targetHitAt || stats(a).pledged < (a.target || FAN_TARGET())) return;
    a.targetHitAt = iso();
    save();
    if (!ctx.mail.enabled()) return;
    for (const to of [...new Set([...(cfg.stageCc || []), cfg.enquiriesTo].filter(Boolean))]) {
      ctx.mail.send({ to, subject: `${a.act} hit ${a.target} pledges: time to make an offer`, html: clubShell(`<h1 style="font-size:26px;margin:0 0 10px">${e(a.act)} reached ${a.target} confirmed pledges</h1><p>Fans have pledged to buy tickets for ${e(a.act)}’s own show at TAM. Make them an offer, then mark it in /stage/manage: if they accept, the fan who started the page gets a free VIP ticket.</p>`, { preheader: `${a.act} reached the pledge target.` }), text: `${a.act} reached ${a.target} confirmed pledges on the TAM Stage.` })
        .catch(() => {});
    }
  }

  // A copy for the team (cfg.stageCc, e.g. Vivian) when an artist is invited to update their page. It leaves
  // out the artist's one-time sign-in link: opening it would sign the reader in as the artist and use it up.
  function copyInvite(a, who) {
    if (!(cfg.stageCc || []).length || !ctx.mail.enabled()) return;
    const page = `${site()}/stage/${a.slug}`;
    const inner = `<h1 style="font-size:28px;margin:0 0 10px">${e(a.act)} has been invited to their page</h1>
      <p>${e((who && who.name) || 'TAM')} has invited <b>${e(a.act)}</b> to update their microverse on the TAM Stage. The invitation went to <b>${e(a.email)}</b>${a.age === 'under18' ? ' (a young artist: the parent or guardian route)' : ''}, with a link to sign in.</p>
      <p>They can now add photos, links to their music and socials, videos and posts. If they lose the email, they can ask for a new link at ${e(site())}/stage/in with that address.</p>
      ${clubButton('See their page', page)}`;
    for (const to of cfg.stageCc) {
      ctx.mail.send({ to, subject: `Copy: ${a.act} invited to their TAM page`, html: clubShell(inner, { preheader: `${a.act} has been invited to update their page.` }), text: `${a.act} has been invited to update their TAM page (${a.email}). Page: ${page}` })
        .catch((err) => console.warn(`Stage invite copy ${a.id}: ${err.message}`));
    }
  }

  function tell(a, subject, heading, body, button) {
    if (!ctx.mail.enabled()) return;
    const inner = `<h1 style="font-size:28px;margin:0 0 10px">${e(heading)}</h1>${body}${button ? clubButton(button[0], button[1]) : ''}`;
    ctx.mail.send({ to: a.email, subject, html: clubShell(inner, { preheader: heading }), text: `${heading}\n\n${body.replace(/<[^>]+>/g, '')}${button ? `\n\n${button[1]}` : ''}` })
      .catch((err) => console.warn(`Stage email ${a.id}: ${err.message}`));
  }

  // ---------- sessions ----------
  const cookieOf = (req) => (new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(req.headers.cookie || '') || [])[1] || '';
  const secure = () => (cfg.siteUrl.startsWith('https:') ? '; Secure' : '');
  function artistOf(req) {
    const c = cookieOf(req);
    const s = c && db.arSessions.find((x) => x.hash === hash(c) && Date.parse(x.expires) > ctx.now());
    return (s && db.arArtists.find((a) => a.id === s.a)) || null;
  }
  async function startSession(res, a) {
    const t = token();
    db.arSessions = db.arSessions.filter((s) => Date.parse(s.expires) > ctx.now()).concat({ hash: hash(t), a: a.id, expires: iso(ctx.now() + 60 * DAY) });
    res.setHeader('Set-Cookie', `${COOKIE}=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 86400}${secure()}`);
    await save();
  }
  const mine = (req) => { const a = artistOf(req); if (!a) throw fail(401, 'Open your page from the link we emailed you.'); return a; };

  async function dropPhoto(a) {
    if (!a.photo) return;
    const file = path.join(ctx.uploadsDir || '', path.basename(a.photo));
    a.photo = '';
    if (ctx.uploadsDir) await fs.unlink(file).catch(() => {});
  }

  function move(a, to, who, message) {
    const from = a.stage;
    a.stage = to;
    a.decisions = (a.decisions || []).concat({ at: iso(), by: who.name, action: to > from ? 'advance' : 'back', from, to, message: text(message, 1000) });
    a.updatedAt = iso();
    // fans who boosted them get a scout bonus on their TAM Club card when they move up
    if (to > from && ctx.club) {
      for (const m of new Set(db.arBoosts.filter((b) => b.a === a.id && b.m).map((b) => b.m))) {
        const mem = db.members.find((x) => x.id === m);
        if (mem) ctx.club.award(mem, 'scout', `${a.id}:${to}`, {});
      }
    }
  }

  function routes(r) {
    // ----- applying and signing in -----
    r.post('/api/stage/apply', async (req, res) => {
      if (linkLimited(req)) throw fail(429, 'Too many tries. Wait a few minutes.');
      const b = await readJson(req, 8 * 1024);
      if (b.consent !== true) throw fail(400, 'Tick the box so we can email you about playing at TAM.');
      const { a, created } = await apply(b, 'stage');
      // a brand-new applicant goes straight to their basic page on this device; anyone else gets the emailed link
      if (created) { await startSession(res, a); return send(res, 201, { ok: true, next: '/stage/me?welcome=1' }); }
      send(res, 201, { ok: true });
    });
    r.post('/api/stage/link', async (req, res) => {
      if (linkLimited(req)) throw fail(429, 'Too many tries. Wait a few minutes.');
      const b = await readJson(req, 1024);
      const mail = cleanEmail(b.email);
      if (!mail) throw fail(400, 'Add a valid email address.');
      // every page this email looks after gets its own link (Hugh Baker: his page and Baker's Dozen)
      for (const a of db.arArtists.filter((x) => x.email === mail && !x.jom)) await mailLink(a).catch((err) => console.warn(`Stage link ${a.id}: ${err.message}`));
      send(res, 200, { ok: true }); // the same answer either way: nobody learns which emails have a page
    });
    r.post('/api/stage/in', async (req, res) => {
      const b = await readJson(req, 1024);
      const l = db.arLinks.find((x) => x.hash === hash(String(b.t || '')) && !x.usedAt && Date.parse(x.expires) > ctx.now());
      const a = l && db.arArtists.find((x) => x.id === l.a);
      if (!a) throw fail(400, 'That link has expired or was already used. Ask for a new one at /stage/in.');
      l.usedAt = iso();
      await startSession(res, a);
      send(res, 200, { ok: true, next: '/stage/me' });
    });
    r.post('/api/stage/signout', async (req, res) => {
      const c = cookieOf(req);
      if (c) db.arSessions = db.arSessions.filter((s) => s.hash !== hash(c));
      res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure()}`);
      await save();
      send(res, 200, { ok: true });
    });

    // ----- the artist's own page -----
    r.get('/api/stage/me', (req, res) => send(res, 200, { artist: ownerView(mine(req)) }));
    r.post('/api/stage/me', async (req, res) => {
      const a = mine(req);
      const b = await readJson(req, 16 * 1024);
      if (b.act !== undefined) a.act = text(b.act, 80) || a.act;
      if (b.plays !== undefined) a.plays = text(b.plays, 120);
      if (b.from !== undefined) a.from = text(b.from, 80);
      if (b.bio !== undefined) { a.bio = text(b.bio, 1500); a.bioBy = 'artist'; }
      if (b.links !== undefined) a.links = cleanLinks(b.links);
      if (b.youtube !== undefined) { a.youtube = ytId(b.youtube); if (b.youtube && !a.youtube) throw fail(400, 'That doesn’t look like a YouTube link.'); }
      if (b.vibe !== undefined && VIBES[b.vibe]) a.vibe = b.vibe;
      if (typeof b.ownWork === 'boolean') a.ownWork = b.ownWork;
      if (a.festivalArtist) a.ownerEdited = true; // their own words from now on, not the profile's
      a.updatedAt = iso();
      await save();
      send(res, 200, { artist: ownerView(a) });
    });
    // move between the pages one person looks after: only pages registered to the same email
    r.post('/api/stage/me/switch', async (req, res) => {
      const a = mine(req);
      const b = await readJson(req, 1024);
      const to = bySlug(text(b.slug, 80));
      if (!to || to.id === a.id || !a.email || to.email !== a.email || to.jom) throw fail(403, 'You can only open your own pages.');
      await startSession(res, to);
      send(res, 200, { artist: ownerView(to) });
    });
    r.post('/api/stage/me/photo', async (req, res) => {
      const a = mine(req);
      const b = await readJson(req, 900 * 1024);
      if (b.remove) { await dropPhoto(a); await save(); return send(res, 200, { artist: ownerView(a) }); }
      const url = await ctx.saveImage(b.photo, `stage-${a.id}-${crypto.randomBytes(6).toString('hex')}`, { what: 'Photos', maxKB: 600 });
      await dropPhoto(a);
      a.photo = url;
      a.photoFrom = '';
      a.updatedAt = iso();
      await save();
      send(res, 200, { artist: ownerView(a) });
    });
    // their posts: Instagram, TikTok, Facebook or YouTube links, and their own photos and videos
    const addPost = async (a, p, caption) => {
      if ((a.posts || []).length >= 24) throw fail(400, 'Your page has 24 posts: remove one to add another.');
      a.posts = (a.posts || []).concat({ id: newId('P', 6), ...p, caption: text(caption, 200), at: iso() });
      a.updatedAt = iso();
      await save();
    };
    r.post('/api/stage/me/post', async (req, res) => {
      const a = mine(req);
      const b = await readJson(req, 4096);
      const p = postOf(b.url);
      if (!p) throw fail(400, POST_HELP);
      await addPost(a, p, b.caption);
      send(res, 201, { artist: ownerView(a) });
    });
    r.post('/api/stage/me/post-photo', async (req, res) => {
      const a = mine(req);
      const b = await readJson(req, 1300 * 1024);
      await addPost(a, { kind: 'image', src: await savePhoto(ctx, b.image, `stage-${a.id}`) }, b.caption);
      send(res, 201, { artist: ownerView(a) });
    });
    r.post('/api/stage/me/post-video', async (req, res, { url }) => {
      const a = mine(req);
      await addPost(a, { kind: 'video', src: await saveVideo(ctx, req, `stage-${a.id}`) }, url.searchParams.get('caption'));
      send(res, 201, { artist: ownerView(a) });
    });
    // show or hide "From the audience", or one photo or message in it
    r.post('/api/stage/me/audience', async (req, res) => {
      const a = mine(req);
      const b = await readJson(req, 512);
      if (typeof b.show === 'boolean') a.audience = b.show;
      if (typeof b.id === 'string' && typeof b.hide === 'boolean') {
        const all = audienceOf(a, { all: true });
        if (!all || ![...all.photos, ...all.notes].some((x) => x.id === b.id)) throw fail(404, 'That isn’t on your page.');
        const set = new Set(a.audienceHidden || []);
        if (b.hide) set.add(b.id); else set.delete(b.id);
        a.audienceHidden = [...set];
      }
      a.updatedAt = iso();
      await save();
      send(res, 200, { artist: ownerView(a) });
    });
    r.post('/api/stage/me/post/:id/remove', async (req, res, { params }) => {
      const a = mine(req);
      const p = (a.posts || []).find((x) => x.id === params.id);
      if (!p) throw fail(404, 'That post isn’t on your page.');
      if (p.src) await dropUpload(ctx, p.src);
      a.posts = a.posts.filter((x) => x !== p);
      await save();
      send(res, 200, { artist: ownerView(a) });
    });
    // "Yes, we'd still love to play at TAM": the artist confirms, with anything they'd like to add.
    r.post('/api/stage/me/still-play', async (req, res) => {
      const a = mine(req);
      const b = await readJson(req, 4096);
      a.stillPlay = { at: iso(), note: text(b.note, 1000), when: text(b.when, 200) };
      a.updatedAt = iso();
      await save();
      send(res, 200, { artist: ownerView(a) });
    });
    r.post('/api/stage/me/adults', async (req, res) => {
      const a = mine(req);
      const b = await readJson(req, 512);
      if (b.confirm !== true) throw fail(400, 'Tick the box to confirm everyone in the act is 18 or over.');
      if (a.age === 'under18') throw fail(409, 'Pages for under-18s are checked by TAM before they can be shared.');
      Object.assign(a, { age: '18+', shareable: true, updatedAt: iso() });
      await save();
      send(res, 200, { artist: ownerView(a) });
    });
    r.post('/api/stage/me/submit', async (req, res) => {
      const a = mine(req);
      if (a.status !== 'draft') throw fail(409, a.status === 'review' ? 'It’s with us: we’ll be in touch.' : 'Your page is already live.');
      const missing = pageChecks(a).filter((c) => !c.done);
      if (missing.length) throw fail(400, `Nearly there. Still to do: ${missing.map((c) => c.label.toLowerCase()).join('; ')}.`);
      a.status = 'review';
      a.submittedAt = iso();
      await save();
      send(res, 200, { artist: ownerView(a) });
    });

    // ----- fans -----
    r.post('/api/stage/:slug/boost', async (req, res, { params }) => {
      const a = bySlug(params.slug);
      if (!isPublic(a)) throw fail(404, 'No such act.');
      if (boostLimited(req)) throw fail(429, 'That’s a lot of boosts. Try again later.');
      const b = await readJson(req, 1024);
      const id = text(b.id, 80);
      if (id.length < 16) throw fail(400, 'Missing browser id.');
      const member = ctx.club && ctx.club.memberOf(req);
      const who = member ? `m:${member.id}` : hash(id);
      // one boost per fan per act per day
      const already = db.arBoosts.some((x) => x.a === a.id && x.who === who && x.day === today());
      if (!already) {
        db.arBoosts.push({ a: a.id, who, m: member ? member.id : null, day: today(), at: iso() });
        if (member) ctx.club.award(member, 'boost', `${a.id}:${today()}`);
        await save();
      }
      send(res, 200, { boosts: db.arBoosts.filter((x) => x.a === a.id).length, already, member: Boolean(member) });
    });
    r.post('/api/stage/:slug/share', async (req, res, { params }) => {
      const a = bySlug(params.slug);
      const b = await readJson(req, 256).catch(() => ({}));
      if (isPublic(a)) { if (b.poster) a.posters = (a.posters || 0) + 1; else a.shares = (a.shares || 0) + 1; save(); }
      send(res, 200, { ok: true });
    });
    // a pledge: "I'll come and see them live". The email stays with TAM, to tell them when the act plays.
    // a fan starts a pledge page for an artist they love (Sieng, 29 Nov)
    r.post('/api/stage/fan-start', async (req, res) => {
      if (linkLimited(req)) throw fail(429, 'Too many tries. Wait a few minutes.');
      const b = await readJson(req, 8 * 1024);
      try {
        const a = await startFanPage(b);
        send(res, 201, { ok: true, slug: a.slug });
      } catch (err) {
        if (err.status === 409 && 'href' in err) return send(res, 409, { error: err.message, href: err.href });
        throw err;
      }
    });
    r.post('/api/stage/:slug/pledge', async (req, res, { params }) => {
      const a = bySlug(params.slug);
      if (!isPublic(a)) throw fail(404, 'No such act.');
      if (pledgeLimited(req)) throw fail(429, 'That’s a lot of pledges. Try again later.');
      const b = await readJson(req, 2048);
      const mail = cleanEmail(b.email);
      if (!mail) throw fail(400, 'Add your email, so we can tell you when they play.');
      if (b.consent !== true) throw fail(400, 'Tick the box so we can email you when they play at TAM.');
      if (mail === a.email) throw fail(400, 'That’s the act’s own email: share your page so fans can pledge.');
      const n = Math.max(1, Math.min(10, parseInt(b.n, 10) || 1));
      // A pledge is a promise to buy a ticket, so it only counts once the email is confirmed (Sieng, 29 Nov:
      // "these pledges have to be more serious and people need to register their email"). One per email per act.
      const was = db.arPledges.find((p) => p.a === a.id && p.email === mail);
      if (was && was.verified !== false) {
        Object.assign(was, { n, name: text(b.name, 40) || was.name, at: iso() });
        a.updatedAt = iso();
        await save();
        return send(res, 200, { pledged: stats(a).pledged, updated: true });
      }
      const t = token();
      if (was) Object.assign(was, { n, name: text(b.name, 40) || was.name, at: iso(), hash: hash(t), expires: iso(ctx.now() + 7 * DAY) });
      else db.arPledges.push({ id: newId('PL', 6), a: a.id, email: mail, name: text(b.name, 40), n, at: iso(), verified: false, hash: hash(t), expires: iso(ctx.now() + 7 * DAY) });
      await save();
      mailPledgeConfirm(a, mail, n, t).catch((err) => console.warn(`Pledge confirm ${a.id}: ${err.message}`));
      send(res, 200, { pledged: stats(a).pledged, pending: true });
    });

    // ----- A&R: staff -----
    const guard = (req) => ctx.team.guard(req, 'ops');
    r.get('/api/stage/manage', (req, res) => {
      const who = guard(req);
      const list = db.arArtists.map(staffView).sort((x, y) => (y.status === 'review') - (x.status === 'review') || y.score - x.score);
      send(res, 200, { me: { name: who.name }, artists: list, stages: STAGES, ratings: RATINGS, vibes: VIBES, pathways: PATHWAYS,
        counts: Object.fromEntries(['draft', 'review', 'live', 'paused', 'declined'].map((k) => [k, db.arArtists.filter((a) => a.status === k).length])) });
    });
    r.post('/api/stage/manage/:id', async (req, res, { params }) => {
      const who = guard(req);
      const a = db.arArtists.find((x) => x.id === params.id);
      if (!a) throw fail(404, 'No such artist.');
      const b = await readJson(req, 8 * 1024);
      switch (b.action) {
        case 'rate': {
          const r0 = {};
          for (const k of Object.keys(RATINGS)) { const v = Number(b.ratings && b.ratings[k]); if (v >= 1 && v <= 5) r0[k] = Math.round(v); }
          if (!Object.keys(r0).length) throw fail(400, 'Give at least one rating from 1 to 5.');
          a.ratings = { ...(a.ratings || {}), [who.name]: { ...r0, at: iso() } };
          break;
        }
        // TAM tidies a page made from an email or form: the act's name, what they play, where from, the bio
        case 'edit': {
          const f = { act: [80, true], plays: [120], from: [80], bio: [1500] };
          const changed = Object.keys(f).filter((k) => typeof b[k] === 'string');
          if (!changed.length) throw fail(400, 'Nothing to change.');
          for (const k of changed) { const v = text(b[k], f[k][0]); if (f[k][1] && !v) throw fail(400, 'The act needs a name.'); a[k] = v; }
          a.decisions = (a.decisions || []).concat({ at: iso(), by: who.name, action: 'edit', message: `Edited ${changed.join(', ')}` });
          break;
        }
        // rewrite the page text from their EPK (and what's there now): the bio is replaced, gaps filled
        case 'write': {
          if (!a.epk && !a.bio && !a.message && !(a.links || []).length) throw fail(400, 'Attach their EPK first (Make a page from an email, with the same email).');
          if (!(await fromEpk(a, { redo: true }))) throw fail(503, 'Page writing is off: set ANTHROPIC_API_KEY on Railway.');
          a.decisions = (a.decisions || []).concat({ at: iso(), by: who.name, action: 'write', message: a.epk ? 'Wrote the page from their EPK' : 'Rewrote the page text' });
          break;
        }
        case 'note': { const t = text(b.note, 1000); if (!t) throw fail(400, 'Write a note.'); a.notes = (a.notes || []).concat({ at: iso(), by: who.name, text: t }); break; }
        case 'approve':
          if (a.status === 'live') throw fail(409, 'Already live.');
          a.status = 'live';
          if (a.stage < 1) move(a, 1, who, b.message || '');
          tell(a, 'Your TAM Stage page is live', 'You’re in orbit 🪐', `<p>Your page is live on the TAM Stage. Share it: every boost from a fan moves you toward your next planet, the Open Night.</p>${b.message ? `<p>${e(b.message)}</p>` : ''}`, ['See my page', `${site()}/stage/${a.slug}`]);
          break;
        case 'sendBack':
          a.status = 'draft';
          a.decisions = (a.decisions || []).concat({ at: iso(), by: who.name, action: 'sendBack', message: text(b.message, 1000) });
          tell(a, 'Your TAM Stage page: a few changes', 'Nearly there', `<p>${e(b.message || 'We’d love a few changes before your page goes live.')}</p>`, ['Edit my page', a.jom ? `${site()}/jom/me` : `${site()}/stage/apply`]);
          break;
        case 'advance': case 'back': {
          if (a.status !== 'live') throw fail(409, 'Put their page live first.');
          const to = b.action === 'advance' ? Math.min(STAGES.length - 1, a.stage + 1) : Math.max(1, a.stage - 1);
          if (to === a.stage) throw fail(409, 'They’re already there.');
          move(a, to, who, b.message);
          if (b.action === 'advance') tell(a, `TAM Stage: you’ve reached ${STAGES[to].name}`, `Next planet: ${STAGES[to].name} ✦`, `<p>${e(STAGES[to].blurb)}</p>${b.message ? `<p>${e(b.message)}</p>` : ''}`, ['See my microverse', `${site()}/stage/${a.slug}`]);
          break;
        }
        case 'played': { const k = ['open', 'showcase', 'headline'].includes(b.what) ? b.what : ''; if (!k) throw fail(400, 'Played what?'); a.played = { ...(a.played || {}), [k]: b.on !== false ? (text(b.date, 20) || today()) : undefined }; break; }
        case 'pause': a.status = 'paused'; a.decisions = (a.decisions || []).concat({ at: iso(), by: who.name, action: 'pause', message: text(b.message, 1000) }); break;
        case 'decline':
          a.status = 'declined';
          a.decisions = (a.decisions || []).concat({ at: iso(), by: who.name, action: 'decline', message: text(b.message, 1000) });
          if (b.email) tell(a, 'Playing at TAM', 'Thanks for asking to play', `<p>${e(b.message || 'Thanks for sending us your music. It isn’t the right fit for TAM’s stages right now, but keep playing and come to an open night: we’d love to hear how you grow.')}</p>`);
          break;
        case 'restore': a.status = 'live'; break;
        // a fan page: TAM's offer to the artist, and the pledge target
        case 'target': { const n = parseInt(b.target, 10); if (!(n >= 5 && n <= 2000)) throw fail(400, 'A target between 5 and 2,000 pledges.'); a.target = n; break; }
        case 'offer': {
          if (!a.fan) throw fail(400, 'Offers are for fan-started pages.');
          const state = ['offered', 'accepted', 'declined', ''].includes(b.state) ? b.state : null;
          if (state === null) throw fail(400, 'Offered, accepted or declined?');
          a.offer = state ? { state, at: iso(), by: who.name } : null;
          a.decisions = (a.decisions || []).concat({ at: iso(), by: who.name, action: `offer-${state || 'cleared'}`, message: text(b.message, 500) });
          // the founder's free VIP ticket: the artist reached the target and said yes
          if (state === 'accepted' && stats(a).pledged >= (a.target || FAN_TARGET()) && a.founder && a.founder.verified && !a.founder.vip) {
            a.founder.vip = iso();
            if (ctx.mail.enabled()) ctx.mail.send({ to: a.founder.email, subject: `${a.act} is playing TAM, and you’re VIP`, html: clubShell(`<h1 style="font-size:28px;margin:0 0 10px">${e(a.act)} said yes! 🎉</h1><p>You started the pledge page for ${e(a.act)}, the fans got them to ${a.target} pledges, and they’ve accepted TAM’s offer to play. As promised, you get a <b>free VIP ticket</b> to the show. We’ll be in touch with the date and your ticket.</p>${clubButton('See the page', `${site()}/stage/${a.slug}`)}`, { preheader: `${a.act} is playing TAM: your VIP ticket is coming.` }), text: `${a.act} accepted TAM's offer to play. You started their pledge page, so you get a free VIP ticket. We'll be in touch with the date.` }).catch(() => {});
          }
          break;
        }
        default: throw fail(400, 'Unknown action.');
      }
      a.updatedAt = iso();
      await save();
      send(res, 200, { artist: staffView(a) });
    });
    // who pledged for an act: to tell them when it's on sale
    r.get('/api/stage/manage/:id/pledges.csv', (req, res, { params }) => {
      guard(req);
      const a = db.arArtists.find((x) => x.id === params.id);
      if (!a) throw fail(404, 'No such artist.');
      const rows = [['Name', 'Email', 'People', 'Pledged'], ...db.arPledges.filter((p) => p.a === a.id).map((p) => [p.name, p.email, p.n, p.at.slice(0, 10)])];
      send(res, 200, rows.map((r0) => r0.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n'), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="pledges-${a.slug}.csv"` });
    });
    // Staff: a page from a play enquiry (fills only what's empty, so the artist's own edits stay), then invite them.
    r.post('/api/stage/invite', async (req, res) => {
      const who = guard(req);
      const b = await readJson(req, 15 * 1024 * 1024); // room for a photo and an EPK (PDF, up to 10MB) from their email
      const mail = cleanEmail(b.email);
      if (!mail) throw fail(400, 'Add the artist’s email.');
      // a festival act's page made from their profile: give it to the artist (Sieng, 29 Nov: "allow her to update her page")
      if (b.slug) {
        const f = bySlug(text(b.slug, 80));
        if (!f || !f.festivalArtist) throw fail(404, 'No festival page with that address.');
        if (f.email && f.email !== mail) throw fail(409, 'That page already belongs to someone. Ask Sieng to move it.');
        // one person can look after several festival pages (Hugh Baker runs his own and Baker’s Dozen's), but not mix them with an applicant's page
        if (db.arArtists.some((x) => x.email === mail && x.id !== f.id && !x.festivalArtist && !x.jom)) throw fail(409, 'That email already has a TAM Stage page.');
        f.email = mail;
        f.decisions = (f.decisions || []).concat({ at: iso(), by: who.name, action: 'invite', message: '' });
        f.updatedAt = iso();
        await save();
        if (b.send !== false) {
          await mailInvite(f).catch((err) => console.warn(`Stage invite ${f.id}: ${err.message}`));
          copyInvite(f, who); // the team's copy: who was invited and to which page, never the artist's sign-in link
        }
        return send(res, 200, { artist: staffView(f) });
      }
      let a = byEmail(mail);
      const created = !a;
      if (!a) {
        const act = text(b.act, 80) || text(b.name, 80);
        if (!act) throw fail(400, 'Add the act’s name.');
        a = { id: newId('AR', 6), slug: uniqueSlug(act), email: mail, name: text(b.name, 80), act, plays: '', from: '', bio: '', links: [], youtube: '', photo: '', vibe: '',
          status: 'draft', stage: 0, source: text(b.source, 40) || 'Play at TAM enquiry', createdAt: iso(), updatedAt: iso(), views: {}, shares: 0, ratings: {}, notes: [], decisions: [], played: {} };
        db.arArtists.push(a);
      }
      const fill = (k, v) => { if (v && !a[k]) a[k] = v; };
      if (b.act && (a.act === a.name || !a.act)) a.act = text(b.act, 80) || a.act;
      fill('name', text(b.name, 80));
      fill('plays', text(b.plays, 120));
      fill('from', text(b.from, 80));
      fill('bio', fansOnly(text(b.bio, 1500)));
      if (!(a.links || []).length) a.links = cleanLinks(b.links);
      fill('youtube', ytId(b.youtube));
      // made from their email (Vivian, 1 Dec: "incorporate all the information they've already sent us"):
      // their videos and posts as posts on the page, the first video up top, and a photo they sent
      const vids = (Array.isArray(b.videos) ? b.videos : []).map((v) => postOf(text(v, 300))).filter((x) => x && x.kind);
      if (!a.youtube) { const v = vids.find((x) => x.kind === 'youtube'); if (v) a.youtube = v.videoId; }
      const have = new Set((a.posts || []).map((x) => x.videoId || x.postId || x.href));
      for (const x of vids) {
        if (x.videoId === a.youtube || have.has(x.videoId || x.postId || x.href) || (a.posts || []).length >= 24) continue;
        have.add(x.videoId || x.postId || x.href);
        a.posts = (a.posts || []).concat({ id: newId('P', 6), ...x, caption: '', at: iso() });
      }
      if (!a.youtube) { const y = (a.links || []).map(ytId).find(Boolean); if (y) a.youtube = y; }
      if (b.photo && !a.photo) a.photo = await ctx.saveImage(b.photo, `stage-${a.id}-${crypto.randomBytes(6).toString('hex')}`, { what: 'Photos', maxKB: 600 });
      // their EPK, attached by the team (Vivian, 2 Dec: "add a function where i can attach their EPK"). Private to
      // the team unless ticked to show on their page, as EPKs often carry phone numbers.
      if (b.epk) a.epk = { url: await savePdf(b.epk, `epk-${a.id}`), name: text(b.epkName, 120) || 'EPK.pdf', at: iso(), by: who.name };
      if (b.epk || a.epk) a.epkPublic = Boolean(b.epkPublic) && Boolean(a.epk);
      a.paths = [...new Set([...(a.paths || []), ...(Array.isArray(b.paths) ? b.paths : []).filter((k) => PATHWAYS[k])])];
      if (['18+', 'under18'].includes(b.age)) a.age = b.age; // before the writer: a young act's page never fetches a photo
      // a page made from an email (or a new EPK) starts full: written from the EPK and what they sent, with their
      // music, videos and a photo (the team can change it in Edit the page text). A failure never stops the page.
      if ((b.epk || created) && b.write !== false) await fromEpk(a, { notes: text(b.note, 1000) }).catch((err) => console.warn(`Stage EPK writer ${a.id}: ${err.message}`));
      if (a.age === 'under18') a.shareable = false;
      if (b.enquiry) a.enquiry = text(b.enquiry, 20);
      if (b.note) a.notes = (a.notes || []).concat({ at: iso(), by: who.name, text: text(b.note, 1000) });
      a.decisions = (a.decisions || []).concat({ at: iso(), by: who.name, action: 'invite', message: '' });
      // TAM can put it live straight away, as their first planet; otherwise it stays private until they send it in
      if (b.live && a.status !== 'live') { a.status = 'live'; if (a.stage < 1) move(a, 1, who, ''); }
      a.updatedAt = iso();
      await save();
      if (b.send !== false) {
        await mailInvite(a).catch((err) => console.warn(`Stage invite ${a.id}: ${err.message}`));
        copyInvite(a, who); // the team's copy (Sieng, 29 Nov: copy Vivian in), never the artist's sign-in link
      }
      send(res, 200, { artist: staffView(a) });
    });
    r.post('/api/stage/import-showcase', async (req, res) => {
      const who = guard(req);
      let added = 0;
      for (const [date, sc] of Object.entries(db.showcases || {})) {
        for (const x of sc.acts || []) {
          if (!x.name || (x.email && byEmail(x.email)) || db.arArtists.some((a) => a.showcaseSlug === x.slug)) continue;
          db.arArtists.push({
            id: newId('AR', 6), slug: uniqueSlug(x.name), email: x.email || '', name: '', act: x.name, plays: x.plays || '', from: (x.from || []).join(', '),
            bio: x.blurb || '', links: (x.links || []).map((l) => l.url || l).filter((u) => /^https:/.test(u)), youtube: (x.song && x.song.youtubeId) || '', photo: x.photo || '',
            vibe: x.vibe || 'stage', ownWork: true, status: 'live', stage: 3, source: 'showcase', showcaseSlug: x.slug, createdAt: iso(), updatedAt: iso(),
            views: {}, shares: 0, ratings: {}, notes: [], played: { open: date, showcase: date }, decisions: [{ at: iso(), by: who.name, action: 'import', from: 0, to: 3, message: '' }],
          });
          added++;
        }
      }
      await save();
      send(res, 200, { added });
    });
  }

  // count a page view (not for the artist themselves or bots)
  function viewed(a, req) {
    if (/bot|crawl|spider|preview|facebookexternalhit|whatsapp|slack|discord|headless/i.test(req.headers['user-agent'] || '')) return;
    const me = artistOf(req);
    if (me && me.id === a.id) return;
    a.views = a.views || {};
    a.views[today()] = (a.views[today()] || 0) + 1;
    save();
  }

  // ---------- JOM acts: a TAM artist profile, if their parent or guardian opts in ----------
  // The profile shows only what TAM has already approved on the act's JOM page,
  // and follows it: an approved JOM update updates the profile. It starts at
  // the Open Night planet (they've played a TAM session) and waits for TAM to
  // review it before it's public. The parent is the contact; they never sign in
  // here: they keep updating the JOM page.
  const byJom = (slug) => db.arArtists.find((a) => a.jom && a.jomSlug === slug);
  function fromJom(j) {
    const yt = (j.posts || []).find((p) => p.kind === 'youtube');
    return {
      act: j.name, plays: j.groupName || 'JOM Youth Music', bio: j.bio || '', photo: j.photo || '',
      links: (j.links || []).filter((l) => /^https:\/\//.test(l)).slice(0, 8), youtube: yt ? yt.videoId : '', posts: (j.posts || []).slice(0, 24),
    };
  }
  function linkJom(j, email, who) {
    let a = byJom(j.slug);
    const firstNight = (j.sessions || []).map((s) => (ctx.content.nightBy.get(s) || {}).date).filter(Boolean).sort()[0] || today();
    if (!a) {
      a = { id: newId('AR', 6), slug: uniqueSlug(j.name), jom: true, jomSlug: j.slug, email, name: who || '', from: '', vibe: 'pop', ownWork: true,
        status: 'review', stage: 2, source: 'JOM opt-in', createdAt: iso(), submittedAt: iso(), views: {}, shares: 0, ratings: {}, notes: [], played: { open: firstNight },
        decisions: [{ at: iso(), by: who || 'Parent or guardian', action: 'jom-opt-in', from: 0, to: 2, message: '' }] };
      db.arArtists.push(a);
    } else if (a.status === 'paused' && a.optedOut) {
      Object.assign(a, { status: 'review', optedOut: false, submittedAt: iso(), email });
    }
    Object.assign(a, fromJom(j), { updatedAt: iso() });
    save();
    return a;
  }
  function syncJom(j) {
    const a = byJom(j.slug);
    if (!a || a.optedOut) return;
    Object.assign(a, fromJom(j), { updatedAt: iso() });
    save();
  }
  function unlinkJom(slug) {
    const a = byJom(slug);
    if (!a) return;
    Object.assign(a, { status: 'paused', optedOut: true, updatedAt: iso() });
    a.decisions = (a.decisions || []).concat({ at: iso(), by: 'Parent or guardian', action: 'jom-opt-out', message: '' });
    save();
  }
  const jomStatus = (slug) => { const a = byJom(slug); return a && !a.optedOut ? { slug: a.slug, status: a.status, planet: STAGES[a.stage].name, href: `/stage/${a.slug}` } : null; };

  const live = () => db.arArtists.filter((a) => a.status === 'live').map(publicView);
  // Acts that want to play at TAM and can be shown (live, or shared by the artist; never private or under-18 drafts):
  // those who've said they'd still love to play first, then by pledges and boosts.
  const wanting = () => db.arArtists.filter((a) => isPublic(a) && !a.festivalArtist && !['paused', 'declined'].includes(a.status) && (a.age !== 'under18' || a.status === 'live'))
    .map((a) => ({ ...publicView(a), keen: Boolean(a.stillPlay) }))
    .sort((x, y) => (y.keen - x.keen) || (y.pledged + y.boosts) - (x.pledged + x.boosts));
  return { routes, apply, settled, fromEpk, shortHref, seedFestivalArtists, startFanPage, confirmFanPage, confirmPledge, fanTarget: FAN_TARGET, publicView, ownerView, artistOf, bySlug, isPublic, live, wanting, viewed, progress, stats, score, suggest, linkJom, syncJom, unlinkJom, jomStatus };
}
