// The TAM Stage: every request to play becomes an act with a microverse;
// artists vet their own page; staff approve, rate and move them up; fans
// boost them (TAM Club members earn points and a scout bonus).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createApp } from '../src/app.js';

const ADMIN = 'admin-token-for-tests';
const PNG = `data:image/png;base64,${Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex').toString('base64')}`;

async function setup(t) {
  const sent = [];
  const resend = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { sent.push(JSON.parse(b)); res.end('{"id":"x"}'); }); });
  await new Promise((r) => resend.listen(0, r));
  const app = await createApp({ env: { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'tamtv-stage-')), ADMIN_TOKEN: ADMIN, EVENTBRITE_SYNC: 'off', RESEND_API_KEY: 're', RESEND_API: `http://127.0.0.1:${resend.address().port}`, MAIL_GAP_MS: '0', STAGE_CC: 'ops@team.test' } });
  await new Promise((r) => app.listen(0, r));
  t.after(() => new Promise((r) => { app.server.closeAllConnections(); app.server.close(() => resend.close(r)); }));
  const B = `http://127.0.0.1:${app.server.address().port}`;
  app.ctx.cfg.siteUrl = B;
  const call = async (p, { method = 'GET', body, cookie = '', headers = {} } = {}) => {
    const r = await fetch(`${B}${p}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const type = r.headers.get('content-type') || '';
    return { status: r.status, headers: r.headers, body: type.includes('json') ? await r.json() : await r.text() };
  };
  const wait = async (n) => { for (let i = 0; i < 100 && sent.length < n; i++) await new Promise((x) => setTimeout(x, 15)); };
  return { app, call, sent, wait, staff: { 'x-staff-token': ADMIN } };
}

test('a request to play becomes a microverse: the artist vets their page, staff approve, rate and move them up; fans boost', async (t) => {
  const { app, call, sent, wait, staff } = await setup(t);

  // the Sunday Showcase call-out (an enquiry) starts a TAM Stage page too
  await call('/api/enquiries', { method: 'POST', body: { kind: 'perform', name: 'Jo', email: 'jo@band.test', company: 'Jo and the Waves', message: 'Soul trio. https://instagram.com/jowaves', pathway: 'showcase' } });
  await wait(1);
  const a0 = app.ctx.db.arArtists.find((a) => a.email === 'jo@band.test');
  assert.ok(a0, 'an act was made');
  assert.equal(a0.source, 'Sunday Showcase call-out');
  assert.deepEqual(a0.links, ['https://instagram.com/jowaves']);
  const mail = sent.find((m) => m.to[0] === 'jo@band.test' && /Your TAM artist page/.test(m.subject));
  assert.match(mail.html, /pledge to see you live/); // an enquiry gets the invitation to update and share their page
  // and why pledges are worth it to them (Vivian, 28 Dec): gauge the crowd, what the night could earn, a full house
  assert.match(mail.html, /Why pledges work for you[\s\S]*Know your crowd before you commit[\s\S]*See what the night could earn[\s\S]*Play to a full room/);
  assert.match(mail.html, /valid for 14 days<\/b> and works once\. When it expires, request a new one/); // Vivian, 28 Dec
  assert.ok(mail, 'they get a link to build their page');

  // not public until TAM puts it live
  assert.equal((await call(`/stage/${a0.slug}`)).status, 404);

  // the emailed link signs them in
  const t0 = /stage\/in\?t=([\w-]+)/.exec(mail.html)[1];
  const signin = await call('/api/stage/in', { method: 'POST', body: { t: t0 } });
  assert.equal(signin.status, 200);
  const cookie = signin.headers.get('set-cookie').split(';')[0];
  assert.equal((await call('/api/stage/in', { method: 'POST', body: { t: t0 } })).status, 400); // once only

  // they vet their own page: they can't send it in until the checklist is done
  let me = (await call('/api/stage/me', { cookie })).body.artist;
  assert.equal(me.canSubmit, false);
  assert.match((await call('/api/stage/me/submit', { method: 'POST', body: {}, cookie })).body.error, /Still to do/);
  assert.equal((await call('/api/stage/me', { method: 'POST', cookie, body: { youtube: 'not a link' } })).status, 400);
  me = (await call('/api/stage/me', { method: 'POST', cookie, body: { plays: 'Soul trio', bio: 'We are a soul trio from Peckham. '.repeat(4), youtube: 'https://youtu.be/dQw4w9WgXcQ', vibe: 'disco', ownWork: true, links: 'https://instagram.com/jowaves\njavascript:alert(1)' } })).body.artist;
  assert.deepEqual(me.links, ['https://instagram.com/jowaves']);
  me = (await call('/api/stage/me/photo', { method: 'POST', cookie, body: { photo: PNG } })).body.artist;
  assert.equal(me.canSubmit, true);
  assert.equal((await call('/api/stage/me/submit', { method: 'POST', body: {}, cookie })).body.artist.status, 'review');
  assert.equal((await call(`/stage/${me.slug}`, { cookie })).status, 200); // they can preview it

  // staff only
  assert.equal((await call('/api/stage/manage')).status, 401);
  let board = (await call('/api/stage/manage', { headers: staff })).body;
  let a = board.artists.find((x) => x.slug === me.slug);
  assert.equal(a.suggest.action, 'review');
  a = (await call(`/api/stage/manage/${a.id}`, { method: 'POST', headers: staff, body: { action: 'approve', message: 'Love the video.' } })).body.artist;
  assert.equal(a.status, 'live');
  assert.equal(a.stage, 1);
  await wait(sent.length + 1);
  assert.ok(sent.some((m) => /page is live/.test(m.subject)));

  // live: the microverse, and on /stage
  const pg = await call(`/stage/${me.slug}`);
  assert.equal(pg.status, 200);
  assert.match(pg.body, /class="mv"/);
  assert.match(pg.body, /Jo and the Waves/);
  assert.match(pg.body, /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
  assert.doesNotMatch(pg.body, /jo@band\.test/);
  assert.match((await call('/stage')).body, /Jo and the Waves/);

  // fans boost: once a day each; TAM Club members earn a point
  const id = 'browser-id-0123456789';
  assert.equal((await call(`/api/stage/${me.slug}/boost`, { method: 'POST', body: { id } })).body.boosts, 1);
  assert.equal((await call(`/api/stage/${me.slug}/boost`, { method: 'POST', body: { id } })).body.already, true);
  // a club member
  const before = sent.length;
  await call('/api/club/join', { method: 'POST', body: { email: 'fan@x.test', name: 'Sam', consent: true } });
  await wait(before + 1);
  const ct = /confirm\?t=([\w-]+)/.exec(sent.slice(before).find((m) => m.to[0] === 'fan@x.test').html)[1];
  const fan = (await call('/api/club/confirm', { method: 'POST', body: { t: ct } })).headers.get('set-cookie').split(/,(?=\s*tam_)/).map((x) => x.split(';')[0].trim()).join('; ');
  const fb = await call(`/api/stage/${me.slug}/boost`, { method: 'POST', body: { id: 'another-browser-0123456' }, cookie: fan });
  assert.equal(fb.body.member, true);
  const pts0 = (await call('/api/club/me', { cookie: fan })).body.member.balance;
  assert.match((await call(`/stage/${me.slug}`)).body, /Early backers[\s\S]*Sam/);

  // staff rate, mark them as having played an open night, and move them up: the backer gets a scout bonus
  await call(`/api/stage/manage/${a.id}`, { method: 'POST', headers: staff, body: { action: 'rate', ratings: { music: 4, presence: 4, original: 5, draw: 3, ready: 4 } } });
  a = (await call(`/api/stage/manage/${a.id}`, { method: 'POST', headers: staff, body: { action: 'played', what: 'open' } })).body.artist;
  assert.equal(a.stats.rating.avg, 4);
  assert.ok(a.score > 40, `score ${a.score}`);
  a = (await call(`/api/stage/manage/${a.id}`, { method: 'POST', headers: staff, body: { action: 'advance', message: 'See you at the Blues Jam' } })).body.artist;
  assert.equal(a.stage, 2);
  assert.equal((await call('/api/club/me', { cookie: fan })).body.member.balance, pts0 + 3);
  assert.equal((await call(`/api/stage/manage/${a.id}`, { method: 'POST', headers: staff, body: { action: 'advance' } })).body.artist.stage, 3);
  // goals for the next planet show what's left
  const v = (await call('/api/stage/me', { cookie })).body.artist;
  assert.ok(v.goals.some((g) => /Sunday Showcase/.test(g.label) && !g.done));
  assert.equal(v.messages[0].message, 'See you at the Blues Jam');

  // the staff notes and ratings never show on the public page
  await call(`/api/stage/manage/${a.id}`, { method: 'POST', headers: staff, body: { action: 'note', note: 'Late to sound check' } });
  assert.doesNotMatch((await call(`/stage/${me.slug}`)).body, /Late to sound check/);
});

test('reserved addresses are kept, and the showcase acts can be brought onto the Stage', async (t) => {
  const { app, call, staff } = await setup(t);
  await call('/api/stage/apply', { method: 'POST', body: { name: 'A', email: 'a@x.test', act: 'Manage', consent: true } });
  const a = app.ctx.db.arArtists.find((x) => x.email === 'a@x.test');
  assert.notEqual(a.slug, 'manage');
  assert.equal((await call('/api/stage/apply', { method: 'POST', body: { name: 'B', email: 'b@x.test', act: 'B' } })).status, 400); // consent
  app.ctx.db.showcases = { '2026-11-22': { acts: [{ slug: 'justyna', name: 'Justyna', plays: 'Pop', vibe: 'pop', email: 'j@x.test', links: [] }] } };
  assert.equal((await call('/api/stage/import-showcase', { method: 'POST', body: {}, headers: staff })).body.added, 1);
  assert.equal((await call('/api/stage/import-showcase', { method: 'POST', body: {}, headers: staff })).body.added, 0);
  const j = app.ctx.db.arArtists.find((x) => x.act === 'Justyna');
  assert.equal(j.stage, 3);
  assert.equal((await call(`/stage/${j.slug}`)).status, 200);
});

test('from the audience: photos and messages the crowd sent at the act\'s Sunday Showcase show on their microverse, and the act can hide them', async (t) => {
  const { app, call, sent, wait, staff } = await setup(t);
  const date = app.ctx.today();
  app.ctx.db.showcases = { [date]: { count: 1, acts: [{ slug: 'loud-band', name: 'Loud Band', plays: 'Rock', email: 'loud@band.test', links: [] }] } };
  // on the night: a message and a photo go up on the big screen
  assert.equal((await call(`/api/showcases/${date}/act/loud-band/wall`, { method: 'POST', body: { name: 'Kim', message: 'What a set!' } })).status, 201);
  assert.equal((await call(`/api/showcases/${date}/act/loud-band/react/photo`, { method: 'POST', body: { image: PNG } })).status, 201);
  // the act's microverse, from the showcase line-up
  assert.equal((await call('/api/stage/import-showcase', { method: 'POST', body: {}, headers: staff })).body.added, 1);
  const slug = app.ctx.db.arArtists.find((a) => a.showcaseSlug === 'loud-band').slug;
  let pg = (await call(`/stage/${slug}`)).body;
  assert.match(pg, /From the audience/);
  assert.match(pg, /What a set!/);
  const photo = /<img src="(\/uploads\/react-loud-band-[^"]+)" alt="A photo from the audience"/.exec(pg);
  assert.ok(photo, 'the audience photo shows');
  // the act signs in and hides the photo, then the whole section
  await call('/api/stage/link', { method: 'POST', body: { email: 'loud@band.test' } });
  await wait(1);
  const tok = /stage\/in\?t=([\w-]+)/.exec(sent.find((m) => m.to[0] === 'loud@band.test').html)[1];
  const cookie = (await call('/api/stage/in', { method: 'POST', body: { t: tok } })).headers.get('set-cookie').split(';')[0];
  const me = (await call('/api/stage/me', { cookie })).body.artist;
  assert.equal(me.audienceAll.photos.length, 1);
  assert.equal(me.audienceAll.notes.length, 1);
  assert.equal((await call('/api/stage/me/audience', { method: 'POST', cookie, body: { id: 'nope', hide: true } })).status, 404);
  await call('/api/stage/me/audience', { method: 'POST', cookie, body: { id: me.audienceAll.photos[0].id, hide: true } });
  pg = (await call(`/stage/${slug}`)).body;
  assert.ok(!pg.includes(photo[1]), 'a hidden photo is gone');
  assert.match(pg, /What a set!/);
  await call('/api/stage/me/audience', { method: 'POST', cookie, body: { show: false } });
  assert.doesNotMatch((await call(`/stage/${slug}`)).body, /From the audience/);
  assert.equal((await call('/api/stage/me/audience', { method: 'POST', cookie, body: { show: true } })).body.artist.audience.photos.length, 0); // still hidden
  // nobody else can change it
  assert.equal((await call('/api/stage/me/audience', { method: 'POST', body: { show: false } })).status, 401);
});

test('every artist on a TAM festival line-up gets a microverse, and a short name.tam.tv link to it', async (t) => {
  const { app, call, staff, sent, wait } = await setup(t);
  const molly = app.ctx.db.arArtists.find((a) => a.festivalArtist === 'molly-chadwick');
  assert.ok(molly, 'Molly has a microverse');
  assert.equal(molly.status, 'live');
  assert.equal(molly.source, 'festival');
  assert.match(molly.bio, /soul singer-songwriter/);
  const page = await call(`/stage/${molly.slug}`);
  assert.equal(page.status, 200);
  assert.match(page.body, /Molly Chadwick/);
  // no school or college on a public page
  const hugh = app.ctx.db.arArtists.find((a) => a.festivalArtist === 'hugh-baker');
  assert.ok(hugh);
  assert.doesNotMatch(hugh.bio, /Berklee|College/);
  // his live video and more videos from his YouTube channel, embedded on the page
  assert.equal(hugh.youtube, 'VCz3jO4J2Dw');
  assert.ok(hugh.posts.length >= 4 && hugh.posts.every((p) => p.kind === 'youtube'));
  const hp = await call(`/stage/${hugh.slug}`);
  assert.match(hp.body, /youtube-nocookie\.com\/embed\/VCz3jO4J2Dw/);
  assert.match(hp.body, /youtube-nocookie\.com\/embed\/LkYfYn0HtgA/);
  assert.match(hp.body, /instagram\.com\/hughbakermusic/);
  // Dana and Gemma from the 16 December line-up too
  const dana = app.ctx.db.arArtists.find((a) => a.festivalArtist === 'danagillespie');
  assert.ok(dana);
  // her own photo, not Bowie's (Vivian, 1 Dec: "we are using Bowie's photo for Dana which is not right")
  assert.doesNotMatch(dana.photo, /bowie/i);
  // seeding again changes nothing
  assert.equal(app.ctx.stage.seedFestivalArtists(), 0);
  // the December show is the key feature, and the pledge is for their own headline show (Sieng, 29 Nov)
  if (new Date(app.ctx.now()).toISOString().slice(0, 10) <= '2026-12-04') {
    assert.match(page.body, /class="st-gig" href="https:\/\/christmas\.tam\.tv\/opening-night\?via=molly"/);
    assert.match(page.body, /Get tickets/);
  }
  assert.match(page.body, /Pledge a headline show/);
  assert.match(page.body, /Give Molly Chadwick their own headline show at TAM/);
  assert.match(molly.links.join(' '), /instagram\.com\/molly_ch_/);
  // her live video and her YouTube videos, and her personal address printed on her poster
  assert.equal(molly.youtube, 'H1t8MV9C5QQ');
  assert.match(page.body, /youtube-nocookie\.com\/embed\/72ZaYpFIx0U/);
  assert.match(page.body, /"link":"https:\/\/molly\.tam\.tv"/);
  assert.match((await call('/stage/hugh-baker')).body, /"link":"https:\/\/hughbaker\.tam\.tv"/);
  assert.equal(app.ctx.content.shortBy.get('hughbaker'), 'hugh-baker');
  // a young artist's page: music only, no age, and flagged under-18
  const gemma = app.ctx.db.arArtists.find((a) => a.festivalArtist === 'gemma-schito');
  assert.equal(gemma.age, 'under18');
  assert.doesNotMatch(gemma.bio, /eleven|years? old|\baged?\b/i);

  // staff hand the page to Molly: her email goes on it and she gets a sign-in link to update it herself
  assert.equal((await call('/api/stage/invite', { method: 'POST', headers: staff, body: { slug: molly.slug, email: 'molly@artist.test', send: false } })).status, 200);
  assert.equal(molly.email, 'molly@artist.test');
  assert.equal(app.ctx.db.arArtists.filter((a) => a.act === 'Molly Chadwick').length, 1, 'no second page');
  assert.equal((await call('/api/stage/invite', { method: 'POST', headers: staff, body: { slug: molly.slug, email: 'someone@else.test', send: false } })).status, 409);
  // the team gets a copy of an invitation, without the artist's sign-in link
  const thomas = app.ctx.db.arArtists.find((a) => a.festivalArtist === 'thomas-caulfield');
  const n0 = sent.length;
  assert.equal((await call('/api/stage/invite', { method: 'POST', headers: staff, body: { slug: thomas.slug, email: 'thomas@artist.test' } })).status, 200);
  await wait(n0 + 2);
  const toArtist = sent.slice(n0).find((m) => m.to[0] === 'thomas@artist.test');
  const copy = sent.slice(n0).find((m) => m.to[0] === 'ops@team.test');
  assert.ok(toArtist && /\/stage\/in\?t=/.test(toArtist.html), 'the artist gets the sign-in link');
  assert.ok(copy, 'the team gets a copy');
  assert.match(copy.subject, /Thomas Caulfield/);
  assert.doesNotMatch(copy.html, /\/stage\/in\?t=/, 'no sign-in link in the copy');
  // one person can look after several festival pages: Hugh runs his own page and Baker's Dozen's
  const hughPage = app.ctx.db.arArtists.find((a) => a.festivalArtist === 'hugh-baker');
  const band = app.ctx.db.arArtists.find((a) => a.festivalArtist === 'bakers-dozen');
  for (const p of [hughPage, band]) assert.equal((await call('/api/stage/invite', { method: 'POST', headers: staff, body: { slug: p.slug, email: 'hugh@artist.test', send: false } })).status, 200);
  assert.equal(hughPage.email, 'hugh@artist.test');
  assert.equal(band.email, 'hugh@artist.test');
  // asking for a sign-in link sends one for each of his pages, and each opens its own page
  const before = app.ctx.db.arLinks.length;
  assert.equal((await call('/api/stage/link', { method: 'POST', body: { email: 'hugh@artist.test' } })).status, 200);
  const fresh = app.ctx.db.arLinks.slice(before).map((l) => l.a).sort();
  assert.deepEqual(fresh, [hughPage.id, band.id].sort());
  // signed in as Hugh: he edits his own page, switches to Baker's Dozen, and can't open anyone else's
  const tok = 'hugh-test-token';
  app.ctx.db.arLinks.push({ hash: (await import('node:crypto')).createHash('sha256').update(tok).digest('hex'), a: hughPage.id, expires: new Date(Date.now() + 864e5).toISOString() });
  const signin = await call('/api/stage/in', { method: 'POST', body: { t: tok } });
  assert.equal(signin.status, 200);
  const cookie = (signin.headers.get('set-cookie') || '').split(';')[0];
  const me = await call('/api/stage/me', { cookie });
  assert.deepEqual(me.body.artist.others.map((o) => o.slug), [band.slug]);
  assert.equal((await call('/api/stage/me', { method: 'POST', cookie, body: { links: 'https://www.instagram.com/hugh\nhttps://open.spotify.com/artist/x' } })).status, 200);
  assert.equal(hughPage.links.length, 2);
  const sw = await call('/api/stage/me/switch', { method: 'POST', cookie, body: { slug: band.slug } });
  assert.equal(sw.status, 200);
  assert.equal(sw.body.artist.slug, band.slug);
  const cookie2 = (sw.headers.get('set-cookie') || '').split(';')[0];
  assert.equal((await call('/api/stage/me/switch', { method: 'POST', cookie: cookie2, body: { slug: molly.slug } })).status, 403, 'not Molly\'s page');
  assert.equal((await call('/api/stage/manage', { cookie: cookie2 })).status, 401, 'no staff pages for artists');

  // molly.tam.tv → her microverse, keeping a campaign tag
  const r = await fetch(`${app.ctx.cfg.siteUrl}/?utm_source=instagram`, { redirect: 'manual', headers: { 'x-forwarded-host': 'molly.tam.tv' } });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), `${app.ctx.cfg.siteUrl}/stage/${molly.slug}?utm_source=instagram`);
  // an unknown name goes home; the real site and jom.tam.tv are untouched
  const x = await fetch(`${app.ctx.cfg.siteUrl}/`, { redirect: 'manual', headers: { 'x-forwarded-host': 'nobody.tam.tv' } });
  assert.equal(x.status, 302);
  assert.equal(x.headers.get('location'), `${app.ctx.cfg.siteUrl}/`);
  assert.equal((await fetch(`${app.ctx.cfg.siteUrl}/`, { redirect: 'manual', headers: { 'x-forwarded-host': 'www.tam.tv' } })).status, 200);
  assert.notEqual((await fetch(`${app.ctx.cfg.siteUrl}/`, { redirect: 'manual', headers: { 'x-forwarded-host': 'jom.tam.tv' } })).headers.get('location') || '', `${app.ctx.cfg.siteUrl}/`);
});

test('an artist with a story page shows it on their microverse in place of the plain bio', async (t) => {
  const { app, call, wait } = await setup(t);
  await call('/api/enquiries', { method: 'POST', body: { kind: 'perform', name: 'L', email: 'l@singer.test', company: 'Lucia Jerez', message: 'Soul singer.', pathway: 'showcase' } });
  await wait(1);
  const a = app.ctx.db.arArtists.find((x) => x.email === 'l@singer.test');
  Object.assign(a, { slug: 'lucia-jerez', status: 'live', bio: 'A plain bio.' });
  const page = await call('/stage/lucia-jerez');
  assert.equal(page.status, 200);
  assert.match(page.body, /<iframe src="\/stories\/lucia-jerez\/"[^>]*data-story/);
  assert.ok(page.body.indexOf('st-story') < page.body.indexOf('st-top'), 'the story leads the page');
  assert.doesNotMatch(page.body, /A plain bio\./);

  const story = await call('/stories/lucia-jerez/');
  assert.equal(story.status, 200);
  assert.match(story.headers.get('content-type'), /text\/html/);
  assert.match(story.body, /<script src="\/stories\/story\.js"><\/script>/); // the site's policy allows no inline scripts
  assert.equal((await call('/stories/harry-yates/')).status, 200);
  assert.doesNotMatch((await call('/stories/harry-yates/')).body, /£|tickets|Jun 2026|26 June|28 June/i); // a profile, not the festival listing (Vivian, 18 Dec)
  assert.doesNotMatch(story.body, /<script>/);
  const bare = await fetch(`${app.ctx.cfg.siteUrl}/stories/lucia-jerez`, { redirect: 'manual' });
  assert.equal(bare.headers.get('location'), '/stories/lucia-jerez/');
  assert.equal((await call('/stories/story.js')).status, 200);
  assert.equal((await call('/stories/story.css')).status, 200);
  assert.equal((await call('/stories/lucia-jerez/sunday-kind-of-love.mp3', { headers: { range: 'bytes=0-9' } })).status, 206);
  assert.equal((await call('/stories/..%2f..%2fpackage.json')).status, 404);
});
