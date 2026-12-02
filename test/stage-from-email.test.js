// Staff make an act's TAM Stage page from the email they sent (Vivian, 1 Dec: "incorporate all the
// information they've already sent us when creating their Microverse page, rather than asking them to
// provide everything again"): bio, links, videos and a photo, optionally live straight away, and an invite.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createApp } from '../src/app.js';

const ADMIN = 'admin-token-for-tests';

test('TAM makes a page from an act’s email: their videos, links and photo, live if we choose, and an invite to claim it', async (t) => {
  const sent = [];
  const resend = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { sent.push(JSON.parse(b)); res.end('{"id":"x"}'); }); });
  await new Promise((r) => resend.listen(0, r));
  const app = await createApp({ env: { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'tamtv-fromemail-')), ADMIN_TOKEN: ADMIN, EVENTBRITE_SYNC: 'off', RESEND_API_KEY: 're', RESEND_API: `http://127.0.0.1:${resend.address().port}`, MAIL_GAP_MS: '0', STAGE_CC: 'team@tam.test' } });
  await new Promise((r) => app.listen(0, r));
  t.after(() => new Promise((r) => { app.server.closeAllConnections(); app.server.close(() => resend.close(r)); }));
  const B = `http://127.0.0.1:${app.server.address().port}`;
  app.ctx.cfg.siteUrl = B;
  const call = async (p, { method = 'GET', body, headers = {} } = {}) => {
    const r = await fetch(`${B}${p}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
  };
  const staff = { 'x-staff-token': ADMIN };
  const photo = `data:image/jpeg;base64,${fs.readFileSync(new URL('../public/img/dana/wmwm/salford-1973.jpg', import.meta.url)).toString('base64')}`;
  const body = {
    act: 'Nayna & Dice', name: 'Nayna', email: 'nayna@duo.test', plays: 'Acoustic soul, R&B and blues', from: 'London',
    bio: 'A singer and guitarist playing soul, R&B and blues, with influences from contemporary classics.',
    videos: ['https://youtu.be/Gg7FN-QJFCc', 'https://youtu.be/ekIUqVPWLu4', 'https://youtu.be/qMIs7xdYPkU'],
    links: ['https://www.instagram.com/naynaanddice/'], photo, age: '18+', live: true, note: 'Played the open mic', source: 'Email to TAM',
  };

  // staff only
  assert.equal((await call('/api/stage/invite', { method: 'POST', body })).status, 401);
  const r = await call('/api/stage/invite', { method: 'POST', headers: staff, body });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const a = app.ctx.db.arArtists.find((x) => x.email === 'nayna@duo.test');
  assert.equal(a.youtube, 'Gg7FN-QJFCc', 'the first video goes up top');
  assert.deepEqual(a.posts.map((p) => p.videoId), ['ekIUqVPWLu4', 'qMIs7xdYPkU'], 'the rest are posts');
  assert.match(a.photo, /^\/uploads\/|^\/media\/|stage-/);
  assert.equal(a.status, 'live');
  assert.equal(a.stage, 1);

  // the page is public, with everything they sent, and never their email
  const pg = await call(`/stage/${a.slug}`);
  assert.equal(pg.status, 200);
  assert.match(pg.body, /Nayna &amp; Dice/);
  assert.match(pg.body, /Gg7FN-QJFCc/);
  assert.match(pg.body, /ekIUqVPWLu4/);
  assert.match(pg.body, /instagram\.com\/naynaanddice/);
  assert.doesNotMatch(pg.body, /nayna@duo\.test/);

  // they're invited to make it their own, and the team gets a copy without the sign-in link
  for (let i = 0; i < 100 && sent.length < 2; i++) await new Promise((x) => setTimeout(x, 15));
  const invite = sent.find((m) => m.to[0] === 'nayna@duo.test');
  assert.match(invite.html, /stage\/in\?t=/);
  const copy = sent.find((m) => m.to[0] === 'team@tam.test');
  assert.ok(copy, 'the team gets a copy');
  assert.doesNotMatch(copy.html, /stage\/in\?t=/);

  // the same email again doesn't duplicate the videos
  await call('/api/stage/invite', { method: 'POST', headers: staff, body: { ...body, photo: '', send: false } });
  assert.equal(app.ctx.db.arArtists.filter((x) => x.email === 'nayna@duo.test').length, 1);
  assert.equal(a.posts.length, 2);

  // without "live", the page stays private until they send it in
  await call('/api/stage/invite', { method: 'POST', headers: staff, body: { act: 'Quiet Act', email: 'quiet@act.test', age: '18+', send: false } });
  const q = app.ctx.db.arArtists.find((x) => x.email === 'quiet@act.test');
  assert.equal(q.status, 'draft');
  assert.equal((await call(`/stage/${q.slug}`)).status, 404);
});
