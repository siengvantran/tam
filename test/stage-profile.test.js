// An act's page as a proper artist profile (Vivian, 29 Dec: "create a proper artist profile page using the
// information they have provided, with the pledge system integrated into it"): what they sent is written up
// with highlights, a press quote, their music, videos and a photo; the page leads with them, and the pledge
// is built in. The writer and the web are stubbed: no test calls the real API or the network.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { extras, fansOnly } from '../src/services/artist-writer.js';
import { findMedia, pageMeta } from '../src/services/artist-media.js';
import { musicOf, musicEmbedHtml, postOf } from '../src/lib/media-posts.js';
import { labelled } from '../src/views/stage.js';

const ADMIN = 'admin-token-for-tests';
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]), Buffer.alloc(4000, 7)]);
const pdf = (s = 'press kit') => `data:application/pdf;base64,${Buffer.from(`%PDF-1.4\n% ${s}\n%%EOF`).toString('base64')}`;
const SP = 'https://open.spotify.com/artist/0abcdefghij1234567890X';

// a fake web: pages with share pictures, images, and a record of every request
function fakeWeb(pages = {}) {
  const seen = [];
  const fetcher = async (url, { maxBytes } = {}) => {
    seen.push(url);
    const p = pages[url];
    if (!p) return null;
    if (p.body.length > maxBytes) return null;
    return { url, type: p.type, body: p.body };
  };
  return { fetcher, seen };
}
const html = (img, extra = '') => ({ type: 'text/html', body: Buffer.from(`<html><head><meta property="og:image" content="${img}">${extra}</head></html>`) });
const img = (b = JPG) => ({ type: 'image/jpeg', body: b });

test('what the writer finds is made safe for a public page', () => {
  const x = extras({
    highlights: ['Debut EP “Night Shifts” out March 2027', 'Played Glastonbury’s Introducing stage', 'Studied at the BRIT School', 'She is 16 years old', 'Bookings: 07700 900123', 'Let me know if it’s a fit for TAM', 'BBC Introducing London: track of the week'],
    quote: { text: '“A voice that stops the room.”', source: 'BBC Introducing' },
    videos: ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://vimeo.com/123456789', 'https://evil.test/x', 'http://youtu.be/dQw4w9WgXcQ'],
    music: [SP, 'https://artist.bandcamp.com/album/night', 'https://soundcloud.com/artist', 'https://instagram.com/x'],
    photos: ['https://example.test/press.jpg', 'javascript:alert(1)'],
  });
  assert.deepEqual(x.highlights, ['Debut EP “Night Shifts” out March 2027', 'Played Glastonbury’s Introducing stage', 'BBC Introducing London: track of the week']);
  assert.deepEqual(x.quote, { text: 'A voice that stops the room.', source: 'BBC Introducing' });
  assert.deepEqual(x.videos, ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://vimeo.com/123456789']);
  assert.deepEqual(x.music, [SP, 'https://artist.bandcamp.com/album/night', 'https://soundcloud.com/artist']);
  assert.deepEqual(x.photos, ['https://example.test/press.jpg']);
  assert.equal(extras({ quote: { text: 'Great', source: '' } }).quote, null, 'a quote needs its source');
  assert.equal(extras({}).highlights.length, 0);
  // ages never reach the story; schools are dropped from drafted text
  assert.equal(fansOnly('She is 15 years old. Her songs are about home.'), 'Her songs are about home.');
  assert.equal(fansOnly('She met the band at college. They play soul.', { schools: true }), 'They play soul.');
});

test('players for Spotify, Apple Music, SoundCloud and Bandcamp, and Vimeo videos', () => {
  assert.match(musicEmbedHtml(musicOf(SP)), /src="https:\/\/open\.spotify\.com\/embed\/artist\/0abcdefghij1234567890X/);
  assert.match(musicEmbedHtml(musicOf('https://open.spotify.com/intl-fr/track/0abcdefghij1234567890X')), /aw-sp short/);
  assert.match(musicEmbedHtml(musicOf('https://music.apple.com/gb/album/night-shifts/123456789')), /embed\.music\.apple\.com\/gb\/album\/night-shifts\/123456789/);
  assert.match(musicEmbedHtml(musicOf('https://soundcloud.com/some-artist')), /w\.soundcloud\.com\/player\/\?url=https%3A%2F%2Fsoundcloud\.com%2Fsome-artist/);
  assert.equal(musicOf('https://artist.bandcamp.com/album/night'), null, 'Bandcamp needs its album number');
  assert.match(musicEmbedHtml(musicOf('https://artist.bandcamp.com/album/night', { bandcamp: { url: 'https://artist.bandcamp.com/album/night', type: 'album', id: 42 } })), /bandcamp\.com\/EmbeddedPlayer\/album=42\//);
  assert.equal(musicOf('https://instagram.com/x'), null);
  assert.deepEqual(postOf('https://vimeo.com/123456789'), { kind: 'vimeo', videoId: '123456789' });
  assert.deepEqual(labelled(['https://open.spotify.com/artist/x', 'https://www.instagram.com/someone/', 'https://youtu.be/dQw4w9WgXcQ', 'https://www.tiktok.com/@someone', 'https://someone.bandcamp.com', 'https://someone-music.test/']).map((l) => l.label),
    ['Spotify', 'Instagram', 'YouTube', 'TikTok', 'Bandcamp', 'Website']);
});

test('a photo when there is none: the press kit, then Spotify, Bandcamp or their website, then their video', async () => {
  // the kit's photo first
  let w = fakeWeb({ 'https://kit.test/press.jpg': img(), [SP]: html('https://i.scdn.test/sp.jpg'), 'https://i.scdn.test/sp.jpg': img() });
  let r = await findMedia(w.fetcher, { kit: ['https://kit.test/press.jpg'], links: [SP], youtube: 'dQw4w9WgXcQ' });
  assert.equal(r.photo.from, 'press kit');
  assert.deepEqual(w.seen, ['https://kit.test/press.jpg']);
  // a broken kit link: their Spotify artist page's picture
  w = fakeWeb({ [SP]: html('https://i.scdn.test/sp.jpg'), 'https://i.scdn.test/sp.jpg': img() });
  r = await findMedia(w.fetcher, { kit: ['https://kit.test/gone.jpg'], links: ['https://instagram.com/someone', SP], youtube: 'dQw4w9WgXcQ' });
  assert.equal(r.photo.from, 'Spotify');
  assert.ok(!w.seen.some((u) => /instagram/.test(u)), 'never scrapes Instagram');
  // not an image (or far too big): their website, then their Bandcamp's player is found as well
  const BC = 'https://someone.bandcamp.com/album/night';
  w = fakeWeb({
    [SP]: html('https://i.scdn.test/huge.jpg'), 'https://i.scdn.test/huge.jpg': img(Buffer.concat([JPG, Buffer.alloc(700 * 1024)])),
    [BC]: html('https://f4.bcbits.test/notimage.jpg', `<meta name="bc-page-properties" content="{&quot;item_type&quot;:&quot;a&quot;,&quot;item_id&quot;:777}">`), 'https://f4.bcbits.test/notimage.jpg': { type: 'image/jpeg', body: Buffer.from('<html>nope</html>'.padEnd(3000)) },
    'https://someone-music.test/': html('/img/me.png'), 'https://someone-music.test/img/me.png': img(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(3000, 1)])),
  });
  r = await findMedia(w.fetcher, { links: [SP, BC, 'https://someone-music.test/'], youtube: 'dQw4w9WgXcQ' });
  assert.equal(r.photo.from, 'their website');
  assert.equal(r.photo.type, 'png');
  assert.deepEqual(r.bandcamp, { url: BC, type: 'album', id: 777 });
  // nothing else: the YouTube thumbnail
  w = fakeWeb({ 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg': img() });
  r = await findMedia(w.fetcher, { links: [SP], youtube: 'dQw4w9WgXcQ' });
  assert.equal(r.photo.from, 'YouTube');
  // no fetcher (tests, or switched off): nothing, and no error
  assert.deepEqual(await findMedia(null, { links: [SP] }), { photo: null, bandcamp: null });
  assert.equal(pageMeta('<meta content="https://x.test/a.jpg" property="og:image">').image, 'https://x.test/a.jpg');
});

test('a page made from a request to play is a full artist profile, with the pledge built in', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tamtv-profile-'));
  const app = await createApp({ env: { DATA_DIR: dir, ADMIN_TOKEN: ADMIN, EVENTBRITE_SYNC: 'off' } });
  await new Promise((r) => app.listen(0, r));
  t.after(() => new Promise((r) => { app.server.closeAllConnections(); app.server.close(r); }));
  const B = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (p, body, headers = { 'x-staff-token': ADMIN }) => {
    const r = await fetch(`${B}${p}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, headers: r.headers, body: ct.includes('json') ? await r.json() : await r.text() };
  };
  const seen = [];
  const draft = (over = {}) => async (x) => {
    seen.push(x);
    return { plays: 'Soul singer and guitarist', from: 'Peckham, London', bio: 'Warm, honest soul about home and night buses.\n\nFor bookings call 07700 900123. Her band plays every Friday in Peckham, and her debut EP came out in May.',
      links: ['https://www.instagram.com/someone/', SP], highlights: ['Debut EP “Night Buses” out now', 'Played the BBC Introducing stage at a summer festival', 'Bookings: someone@artist.test'],
      quote: { text: 'A voice that stops the room.', source: 'A London music blog' }, videos: ['https://youtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=9bZkp7rhitI'],
      music: [SP], photos: ['https://kit.test/press.jpg'], ...over };
  };
  app.ctx.artistWriter = { enabled: () => true, draft: draft() };
  const web = fakeWeb({ [SP]: html('https://i.scdn.test/sp.jpg'), 'https://i.scdn.test/sp.jpg': img() });
  app.ctx.webFetch = web.fetcher;

  // "Make a page from an email" with the EPK: everything is merged in, and what the team typed stays
  const r = await call('/api/stage/invite', { act: 'Kemi Example', email: 'kemi@artist.test', plays: 'Afro-soul', links: ['https://someone-music.test/'], age: '18+', live: true, send: false, epk: pdf('Kemi') });
  assert.equal(r.status, 200);
  let a = app.ctx.db.arArtists.find((x) => x.email === 'kemi@artist.test');
  assert.equal(seen.length, 1);
  assert.equal(a.plays, 'Afro-soul', 'the team’s words stay');
  assert.equal(a.from, 'Peckham, London');
  assert.doesNotMatch(a.bio, /07700/, 'no contact details on the page');
  assert.deepEqual(a.highlights, ['Debut EP “Night Buses” out now', 'Played the BBC Introducing stage at a summer festival']);
  assert.deepEqual(a.quote, { text: 'A voice that stops the room.', source: 'A London music blog' });
  assert.deepEqual(a.music, [SP]);
  assert.deepEqual(a.links, ['https://someone-music.test/', SP, 'https://www.instagram.com/someone/']);
  assert.equal(a.youtube, 'dQw4w9WgXcQ');
  assert.ok(a.posts.some((p) => p.videoId === '9bZkp7rhitI'), 'more videos become posts');
  assert.match(a.photo, /^\/uploads\/stage-.*\.jpg$/);
  assert.equal(a.photoFrom, 'Spotify', 'the kit’s photo link was dead, so their Spotify picture');
  assert.ok(fs.existsSync(path.join(dir, 'uploads', path.basename(a.photo))));
  assert.equal(r.body.artist.photoFrom, 'Spotify');

  // the public page: the artist first (photo, name, highlights), then Listen, Watch, their story and the quote;
  // labelled links; the pledge panel; the TAM Stage path last
  const pg = await call(`/stage/${a.slug}`, null, {});
  assert.equal(pg.status, 200);
  const p = pg.body;
  assert.match(p, /class="st-hero-pic"><img src="\/uploads\/stage-/);
  assert.match(p, /<h1>Kemi Example<\/h1>/);
  assert.match(p, /class="st-highlights"><li>Debut EP “Night Buses” out now<\/li>/);
  assert.match(p, /id="listen"><h2 class="st-h">Listen<\/h2><div class="aw-embed aw-music aw-sp[^"]*"><iframe src="https:\/\/open\.spotify\.com\/embed\/artist\/0abcdefghij1234567890X/);
  assert.match(p, /id="watch"><h2 class="st-h">Watch<\/h2>[\s\S]*youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
  assert.match(p, /About Kemi Example[\s\S]*Warm, honest soul/);
  assert.match(p, /class="st-quote"><blockquote>“A voice that stops the room\.”<\/blockquote><figcaption>A London music blog<\/figcaption>/);
  assert.match(p, /<a href="https:\/\/open\.spotify\.com\/artist\/0abcdefghij1234567890X" target="_blank" rel="noopener"><b>Spotify<\/b> ↗/);
  assert.match(p, /<b>Instagram<\/b> ↗/);
  assert.match(p, /<b>Website<\/b> ↗/);
  assert.doesNotMatch(p, />open\.spotify\.com ↗/, 'no bare hostnames');
  assert.match(p, /Want to see Kemi Example live at TAM\?[\s\S]*data-pledge="kemi-example"[\s\S]*data-pledged/);
  assert.ok(p.indexOf('st-hero-pic') < p.indexOf('id="listen"') && p.indexOf('id="listen"') < p.indexOf('class="st-pledge"'), 'the artist leads the page');
  assert.ok(p.indexOf('class="st-pledge"') < p.indexOf('class="mv"') && p.indexOf('data-boost=') > p.indexOf('class="st-pledge"'), 'the TAM Stage path comes after');
  assert.doesNotMatch(p, /someone@artist\.test|07700/);
  assert.match(pg.headers.get('content-security-policy'), /frame-src [^;]*https:\/\/open\.spotify\.com/);

  // the Play at TAM enquiry form: the page is written from their message, in the background
  app.ctx.artistWriter = { enabled: () => true, draft: draft({ photos: [], links: [] }) };
  const enq = await call('/api/enquiries', { kind: 'perform', name: 'Jo', email: 'jo@band.test', company: 'Jo and the Waves', message: `Soul trio from Deptford, EP out in May. ${SP}`, pathway: 'showcase' }, {});
  assert.ok(enq.status < 300);
  const before = seen.length; // the enquiry makes the page after answering, so wait for the writer to be asked
  for (let i = 0; i < 200 && seen.length === before; i++) await new Promise((x) => setTimeout(x, 10));
  await app.ctx.stage.settled();
  a = app.ctx.db.arArtists.find((x) => x.email === 'jo@band.test');
  assert.equal(a.source, 'Showcase Night call-out');
  assert.match(seen.at(-1).sent, /Soul trio from Deptford/);
  assert.deepEqual(seen.at(-1).links, [SP]);
  assert.match(a.bio, /^Warm, honest soul/);
  assert.equal(a.photoFrom, 'Spotify');
  assert.equal(a.highlights.length, 2);

  // the apply form: their own story stays theirs; the writer adds what's missing, from their answers
  const me = await call('/api/stage/apply', { name: 'Mo', email: 'mo@band.test', act: 'Mo Soul', age: '18+', consent: true, paths: ['openmic'], links: `${SP}\nhttps://youtu.be/dQw4w9WgXcQ`,
    about: 'Mo writes soul songs on night shifts.', story: { hook: 'A nurse who writes soul songs on night shifts' }, draw: { lastGig: 'The Windmill: about 40' } }, {});
  assert.equal(me.status, 201);
  await app.ctx.stage.settled();
  a = app.ctx.db.arArtists.find((x) => x.email === 'mo@band.test');
  assert.match(seen.at(-1).sent, /A nurse who writes soul songs[\s\S]*Last gig: The Windmill/);
  assert.equal(a.bio, 'Mo writes soul songs on night shifts.', 'the artist’s own words are never replaced');
  assert.equal(a.plays, 'Soul singer and guitarist');
  assert.ok(a.photo);

  // young acts never get a photo from the web: under-18 on the form, or JOM
  web.seen.length = 0;
  await call('/api/stage/apply', { name: 'Parent', email: 'parent@family.test', act: 'Young Band', age: 'under18', consent: true, paths: ['jom'], links: SP }, {});
  await app.ctx.stage.settled();
  const young = app.ctx.db.arArtists.find((x) => x.email === 'parent@family.test');
  assert.equal(young.photo, '');
  assert.ok(!web.seen.some((u) => /scdn|ytimg|kit\.test/.test(u)), 'no image was fetched');
  await call('/api/stage/invite', { act: 'Teen Act', email: 'guardian@family.test', age: 'under18', send: false, epk: pdf() });
  assert.equal(app.ctx.db.arArtists.find((x) => x.email === 'guardian@family.test').photo, '');
  // or when what they sent says so: the age never reaches the page, and no photo is fetched
  app.ctx.artistWriter = { enabled: () => true, draft: draft({ bio: 'Lee is 15 years old. Lee writes bright indie-pop songs about south London and plays them with a loop pedal.' }) };
  const lee = (await call('/api/stage/invite', { act: 'Lee Example', email: 'lee@family.test', send: false, epk: pdf() })).body.artist;
  assert.equal(lee.photo, '');
  assert.doesNotMatch(lee.bio, /15 years old/);
  assert.ok(!web.seen.some((u) => /scdn|ytimg|kit\.test/.test(u)), 'no image was fetched');

  // the writer or the web failing never stops a page
  app.ctx.artistWriter = { enabled: () => true, draft: async () => { throw new Error('down'); } };
  app.ctx.webFetch = async () => { throw new Error('offline'); };
  assert.equal((await call('/api/stage/apply', { name: 'Ade', email: 'ade@band.test', act: 'Ade', age: '18+', consent: true, paths: ['openmic'], links: SP }, {})).status, 201);
  await app.ctx.stage.settled();
  app.ctx.artistWriter = { enabled: () => true, draft: draft({ photos: [] }) };
  const ok = await call('/api/stage/invite', { act: 'Bo', email: 'bo@band.test', age: '18+', send: false, links: [SP] });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.artist.photo, '');
  assert.ok(ok.body.artist.highlights.length, 'the text is still written');

  // "Write it from their EPK" on the A&R board fills photo, video, music and highlights for an existing page
  app.ctx.artistWriter = { enabled: () => false, draft: async () => ({}) };
  const old = (await call('/api/stage/invite', { act: 'Sara Example', email: 'sara@artist.test', bio: 'Soulful singer-songwriter from South London.', age: '18+', live: true, send: false })).body.artist;
  assert.equal(old.highlights.length, 0);
  app.ctx.artistWriter = { enabled: () => true, draft: draft() };
  app.ctx.webFetch = web.fetcher;
  const w = await call(`/api/stage/manage/${old.id}`, { action: 'write' });
  assert.equal(w.status, 200);
  assert.equal(w.body.artist.highlights.length, 2);
  assert.equal(w.body.artist.youtube, 'dQw4w9WgXcQ');
  assert.ok(w.body.artist.photo);
  assert.match(w.body.artist.bio, /^Warm, honest soul/);
});
