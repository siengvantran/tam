// The Open Mic and the Blues Jam sell their own dates through TAM's box office, right on their pages,
// with no set-up in /shows (Vivian, 29 Dec: "When I click on the ticket for the Blues / Open Mic, it still
// directs me to the What's On page. I thought we have discussed already that customers can get tickets
// directly at the TAM page").

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

const ADMIN = 'admin-token-for-tests';
const headerTickets = (page) => (/<a class="btn hot small" href="([^"]*)">Tickets<\/a>/.exec(page) || [])[1];

async function start(at) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tamtv-series-'));
  // TAM's Eventbrite listing: a Blues Jam Saturday at £4, and a Junior Open Mic (which TAM doesn't sell here)
  fs.writeFileSync(path.join(dir, 'eventbrite-live.json'), JSON.stringify({ fetchedAt: at, events: [
    { id: '901', name: 'The Great British Blues Jam', date: '2027-01-09', time: '16:00', url: 'https://www.eventbrite.co.uk/e/blues-901',
      tickets: [{ id: '77', name: 'General Admission', kind: 'paid', price: 400, fee: 60, status: 'AVAILABLE', about: '' },
        { id: '78', name: 'Support the jam', kind: 'donation', price: 0, status: 'AVAILABLE', about: '' }], from: 400, priceText: '£4' },
    { id: '902', name: 'JOM - Junior Open Mic', date: '2027-01-24', time: '14:00', url: 'https://www.eventbrite.co.uk/e/jom-902',
      tickets: [{ id: '79', name: 'Ticket', kind: 'paid', price: 500, status: 'AVAILABLE', about: '' }], from: 500, priceText: '£5' },
  ] }));
  const app = await createApp({ env: { DATA_DIR: dir, ADMIN_TOKEN: ADMIN, SITE_URL: 'http://tam.test', EVENTBRITE_SYNC: 'off' }, now: () => Date.parse(at) });
  await new Promise((r) => app.listen(0, r));
  const B = `http://127.0.0.1:${app.server.address().port}`;
  const get = async (p) => (await fetch(`${B}${p}`)).text();
  const post = async (p, body) => { const r = await fetch(`${B}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  return { app, get, post, close: () => new Promise((r) => { app.server.closeAllConnections(); app.server.close(r); }) };
}

test('Open Mic Wednesdays are a free guest list booked on the Open Mic page', async (t) => {
  const s = await start('2026-12-29T12:00:00Z');
  t.after(s.close);
  const page = await s.get('/open-mic');
  assert.match(page, /id="book"/, 'the booking form is on the page');
  assert.equal(headerTickets(page), '#book', 'the header Tickets button stays on the page');
  assert.match(page, /href="#book">Book your free place<\/a>/);
  assert.match(page, /data-night="tam-open-mic-hosted-by-dr-pat-hinds-2027-01-13" data-pick-night>Book ↓/, '13 Jan books here');
  assert.doesNotMatch(page, /friday\.tam\.tv\/events\/tam-open-mic[^"]*"[^>]*>RSVP/, 'no date sends people to another site to RSVP');

  const night = 'tam-open-mic-hosted-by-dr-pat-hinds-2027-01-13';
  const b = await s.post('/api/bookings', { night, type: 'guest', qty: 2, name: 'Test Guest', email: 'guest@example.com' });
  assert.ok(b.status < 300, JSON.stringify(b.body));
  assert.equal(b.body.total ?? (b.body.booking || {}).total ?? 0, 0, 'the guest list is free');
});

test('Blues Jam Saturdays sell at the Eventbrite price on the Blues Jam page; the Junior Open Mic is left alone', async (t) => {
  const s = await start('2026-12-29T12:00:00Z');
  t.after(s.close);
  const page = await s.get('/great-british-blues-jam');
  assert.match(page, /id="book"/, 'the booking form is on the jam page');
  assert.equal(headerTickets(page), '#book');
  assert.match(page, /<a href="#book">Tickets<\/a>/, "the date's own Tickets link stays on the page");
  assert.match(page, /General Admission/, 'the same ticket type as on Eventbrite');
  assert.doesNotMatch(page, /Support the jam/, 'donations stay on Eventbrite');
  assert.doesNotMatch(page, /<a href="https:\/\/www\.eventbrite\.co\.uk\/e\/blues-901">Tickets<\/a>/, 'the date no longer links out to Eventbrite');

  const jom = await s.get('/whats-on');
  assert.match(jom, /JOM - Junior Open Mic/);
  const jomPage = await s.get('/open-mic');
  assert.doesNotMatch(jomPage, /JOM - Junior Open Mic/, 'the Junior Open Mic is not an Open Mic night');
});
