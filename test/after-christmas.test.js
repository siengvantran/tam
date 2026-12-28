// After Christmas the site drops its Christmas look, and the Open Mic and Blues Jam pages sell their own
// nights (Vivian, 28 Dec: "remove the Christmas theme of the site now as Christmas has past", and "for the
// Blues, Open Mic etc, we need to be able for people to get the ticket on that page directly").

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

const ADMIN = 'admin-token-for-tests';

async function start(at) {
  const clock = { t: Date.parse(at) };
  const app = await createApp({ env: { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'tamtv-afterxm-')), ADMIN_TOKEN: ADMIN, SITE_URL: 'http://tam.test', EVENTBRITE_SYNC: 'off' }, now: () => clock.t });
  await new Promise((r) => app.listen(0, r));
  const B = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (p, body) => {
    const r = await fetch(`${B}${p}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-staff-token': ADMIN }, body: body ? JSON.stringify(body) : undefined });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
  };
  return { app, call, close: () => new Promise((r) => { app.server.closeAllConnections(); app.server.close(r); }) };
}

const headerTickets = (page) => (/<a class="btn hot small" href="([^"]*)">Tickets<\/a>/.exec(page) || [])[1];

test('from 28 December the home page and menu are no longer Christmas', async (t) => {
  const before = await start('2026-12-20T15:00:00Z');
  t.after(before.close);
  const xmas = (await before.call('/')).body;
  assert.match(xmas, /xm-snow/, 'still Christmas on 20 December');
  assert.match(xmas, /class="fest-link"/);

  const s = await start('2026-12-28T15:00:00Z');
  t.after(s.close);
  const home = (await s.call('/')).body;
  assert.doesNotMatch(home, /xm-snow|id="christmas-shows"|fest-banner/, 'no snow, tree, Christmas list or festival banner');
  assert.doesNotMatch(home, /class="fest-link"/, 'The Best Christmas Ever is out of the menu');
  assert.doesNotMatch(home, /Christmas party for 12|Christmas at TAM|Cheapest night before Christmas/);
  assert.doesNotMatch(home, /cXdu_jnTcPI/, 'the site song is no longer the Christmas song');
  assert.match(home, /14S-mbMlF8w|Andy Warhol/, 'it is Andy Warhol, the song Bowie wrote for Dana (Vivian, 28 Dec)');
  assert.equal(headerTickets(home), '/whats-on#book');
  // the last festival night is still on sale on its own page
  assert.equal((await s.call('/the-best-christmas-ever')).status, 200);
});

test('Open Mic dates sold by TAM are booked on the Open Mic page itself', async (t) => {
  const s = await start('2026-12-28T15:00:00Z');
  t.after(s.close);
  // without any box office dates, the page keeps its RSVP links
  const plain = (await s.call('/open-mic')).body;
  assert.doesNotMatch(plain, /id="book"/);
  assert.equal(headerTickets(plain), '/whats-on#book');

  // a free guest list on tam.tv for a Wednesday, set up in /shows
  const made = await s.call('/api/shows', { date: '2027-01-20', title: 'TAM Open Mic', doors: '18:45', ends: '22:30' });
  assert.ok(made.status < 300, JSON.stringify(made.body));
  const id = made.body.id;
  const saved = await s.call(`/api/shows/${id}`, { summary: 'Bring a song, a poem or your band.', description: 'Hosted by Dr. Pat Hinds.', sales: { mode: 'rsvp', capacity: 60 } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal((await s.call(`/api/shows/${id}/status`, { status: 'published' })).body.status, 'published');

  const page = (await s.call('/open-mic')).body;
  assert.match(page, /id="book"/, 'the box office is on the page');
  assert.equal(headerTickets(page), '#book', 'the header Tickets button stays on the page');
  assert.match(page, /<a class="btn hot" href="#book">Book your free place<\/a>|data-pick-night>Book ↓/);
  assert.match(page, new RegExp(`data-night="${saved.body.slug}" data-pick-night`), 'its date in the list books it here');
  assert.match(page, /friday\.tam\.tv\/events\/tam-open-mic/, 'dates still run on friday.tam.tv keep their RSVP');
  assert.match(page, /\/js\/festival\.js/);
});
