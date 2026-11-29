// Fan-started pledge pages (Sieng, 29 Nov): anyone can start a "pledge to see" page for an artist they
// love; one page per artist; pledges count once their email is confirmed; if the artist reaches the
// target and accepts TAM's offer, the fan who started the page gets a free VIP ticket.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createApp } from '../src/app.js';

const ADMIN = 'admin-token-for-tests';

test('a fan starts a pledge page, fans confirm their pledges, and the founder wins a VIP ticket when the artist says yes', async (t) => {
  const sent = [];
  const resend = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { sent.push(JSON.parse(b)); res.end('{"id":"x"}'); }); });
  await new Promise((r) => resend.listen(0, r));
  const app = await createApp({ env: { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'tamtv-fan-')), ADMIN_TOKEN: ADMIN, EVENTBRITE_SYNC: 'off', RESEND_API_KEY: 're', RESEND_API: `http://127.0.0.1:${resend.address().port}`, MAIL_GAP_MS: '0', ENQUIRIES_TO: 'team@tam.test' } });
  await new Promise((r) => app.listen(0, r));
  t.after(() => new Promise((r) => { app.server.closeAllConnections(); app.server.close(() => resend.close(r)); }));
  const B = `http://127.0.0.1:${app.server.address().port}`;
  app.ctx.cfg.siteUrl = B;
  const staff = { 'x-staff-token': ADMIN };
  const call = async (p, { method = 'GET', body, headers = {} } = {}) => {
    const r = await fetch(`${B}${p}`, { method, redirect: 'manual', headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
  };
  const mailTo = async (to, re) => {
    for (let i = 0; i < 100 && !sent.some((m) => m.to[0] === to && re.test(m.html)); i++) await new Promise((x) => setTimeout(x, 15));
    return sent.filter((m) => m.to[0] === to && re.test(m.html)).pop();
  };
  const linkIn = (m, p) => new RegExp(`${p}\\?t=([\\w-]+)`).exec(m.html)[1];

  // the start page
  const form = await call('/stage/start');
  assert.equal(form.status, 200);
  assert.match(form.body, /free VIP ticket/);
  assert.match((await call('/stage')).body, /href="\/stage\/start"/);

  // serious: who the artist is (Instagram), why, an email, 18+, consent
  const base = { act: 'Finn Askew', instagram: 'https://www.instagram.com/finnaskew/?hl=en', why: 'Saw him in Peckham last month and the whole room sang along.', name: 'Sam Rivers', email: 'sam@fan.test', adult: true, consent: true };
  assert.match((await call('/api/stage/fan-start', { method: 'POST', body: { ...base, instagram: '' } })).body.error, /Instagram/);
  assert.match((await call('/api/stage/fan-start', { method: 'POST', body: { ...base, adult: false } })).body.error, /18 or over/);
  assert.match((await call('/api/stage/fan-start', { method: 'POST', body: { ...base, why: 'great' } })).body.error, /why/);
  const started = await call('/api/stage/fan-start', { method: 'POST', body: base });
  assert.equal(started.status, 201);
  const slug = started.body.slug;
  assert.equal(slug, 'finn-askew');
  const a = app.ctx.db.arArtists.find((x) => x.slug === slug);
  assert.equal(a.instagram, 'finnaskew');
  assert.equal(a.status, 'pending');
  assert.equal((await call(`/stage/${slug}`)).status, 404, 'not live until the founder confirms their email');
  assert.ok(await mailTo('team@tam.test', /A fan started a page for Finn Askew/), 'the team hears about it');

  // one page per artist: the same Instagram (any form), or the same name
  assert.equal((await call('/api/stage/fan-start', { method: 'POST', body: { ...base, act: 'Finn', instagram: '@FinnAskew', email: 'other@fan.test' } })).status, 409);
  assert.equal((await call('/api/stage/fan-start', { method: 'POST', body: { ...base, instagram: '@someoneelse', email: 'other@fan.test' } })).status, 409);

  // the founder confirms: the page goes live, and their pledge is the first
  const confirmMail = await mailTo('sam@fan.test', /stage\/start\/confirm\?t=/);
  assert.match(confirmMail.html, /free VIP ticket/);
  const ok = await call(`/stage/start/confirm?t=${linkIn(confirmMail, 'stage/start/confirm')}`);
  assert.equal(ok.status, 200);
  assert.match(ok.body, /page is live/);
  const pg = await call(`/stage/${slug}`);
  assert.equal(pg.status, 200);
  assert.match(pg.body, /Started by Sam, a fan · not run by Finn Askew/);
  assert.match(pg.body, /<b>1<\/b> of <b>50<\/b> confirmed pledges/);
  assert.match(pg.body, /instagram\.com\/finnaskew/);
  assert.doesNotMatch(pg.body, /sam@fan\.test/, 'the founder’s email never shows');
  assert.match(pg.body, /Pledge to buy a ticket/);
  // now a second fan trying to start it is sent to the page
  const dup = await call('/api/stage/fan-start', { method: 'POST', body: { ...base, email: 'other@fan.test' } });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.href, `/stage/${slug}`);

  // a fan pledges: it counts only when they confirm by email
  const board = async () => (await call('/api/stage/manage', { headers: staff })).body.artists.find((x) => x.slug === slug);
  const id = (await board()).id;
  assert.equal((await call(`/api/stage/manage/${id}`, { method: 'POST', headers: staff, body: { action: 'target', target: 5 } })).status, 200);
  for (const [i, who] of ['ana', 'bo', 'cy', 'di'].entries()) {
    const r = (await call(`/api/stage/${slug}/pledge`, { method: 'POST', body: { name: who, email: `${who}@fan.test`, n: 1, consent: true } })).body;
    assert.equal(r.pending, true);
    assert.equal(r.pledged, 1 + i, 'pending pledges don’t count');
    const m = await mailTo(`${who}@fan.test`, /stage\/pledge\?t=/);
    assert.match(m.html, /buy a ticket when Finn Askew plays their own show at TAM/);
    assert.equal((await call(`/stage/pledge?t=${linkIn(m, 'stage/pledge')}`)).status, 200);
  }
  assert.equal((await board()).stats.pledged, 5);
  assert.ok(await mailTo('team@tam.test', /reached 5 confirmed pledges/), 'the team is told the target is reached');

  // TAM makes the offer; the artist accepts: the founder wins a free VIP ticket
  assert.equal((await call(`/api/stage/manage/${id}`, { method: 'POST', headers: staff, body: { action: 'offer', state: 'offered' } })).status, 200);
  assert.match((await call(`/stage/${slug}`)).body, /TAM has made Finn Askew an offer/);
  await call(`/api/stage/manage/${id}`, { method: 'POST', headers: staff, body: { action: 'offer', state: 'accepted' } });
  assert.ok(a.founder.vip, 'the founder’s VIP ticket is recorded');
  const vip = await mailTo('sam@fan.test', /free VIP ticket/);
  assert.match(vip.subject, /you’re VIP/);
  assert.match((await call(`/stage/${slug}`)).body, /said yes: they’re playing TAM/);
});
