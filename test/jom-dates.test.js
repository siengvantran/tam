// JOM's next two Sundays at TAM, listed on tam.tv first (Vivian, 29 Dec: "We have two more JOM events coming up at
// TAM on Sunday 24th January and Sunday 21st February ... All events should be published on the TAM website first,
// before being published on Eventbrite").

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

test('JOM on 24 January and 21 February: on What’s On, with their own pages, and on the JOM hub', async (t) => {
  const app = await createApp({ env: { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'tamtv-jomdates-')), ADMIN_TOKEN: 'admin-token-for-tests', SITE_URL: 'http://tam.test', EVENTBRITE_SYNC: 'off' }, now: () => Date.parse('2026-12-29T12:00:00Z') });
  await new Promise((r) => app.listen(0, r));
  t.after(() => new Promise((r) => { app.server.closeAllConnections(); app.server.close(r); }));
  const B = `http://127.0.0.1:${app.server.address().port}`;
  const get = async (p) => { const r = await fetch(`${B}${p}`); return { status: r.status, body: await r.text() }; };

  const whatsOn = (await get('/whats-on')).body;
  for (const slug of ['jom-junior-youth-open-mic-young-talent-live-2027-01-24', 'jom-junior-youth-open-mic-young-talent-live-2027-02-21']) {
    assert.match(whatsOn, new RegExp(`/events/${slug}`), `${slug} is on What’s On`);
    const page = await get(`/events/${slug}`);
    assert.equal(page.status, 200);
    assert.match(page.body, /JOM Junior &amp; Youth Open Mic: Young Talent Live!/);
    assert.match(page.body, /the next generation of musicians/);
    assert.match(page.body, /12pm|12:00/, 'from midday');
    assert.doesNotMatch(page.body, /\bages? \d|aged \d|years old/i, 'no ages on the page');
  }
  const hub = (await get('/jom')).body;
  assert.match(hub, /Next JOM session at TAM/);
  assert.match(hub, /See the session/, 'no tickets yet: the hub links to the session page');
  assert.doesNotMatch(hub, /Get free tickets/);
  assert.doesNotMatch(hub, /Best Christmas Ever 2026: apply now/, 'Christmas is over');
});
