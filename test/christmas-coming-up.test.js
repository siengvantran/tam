// The Christmas shows, in date order, near the top of the home page, and the same list as JSON for
// friday.tam.tv (Sieng, 2 Dec: "add the upcoming events for the christmas shows to the tam.tv home
// page in order of date").

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

test('the home page lists every Christmas show still to come, in date order, above the rest', async (t) => {
  const clock = { t: Date.parse('2026-12-02T15:00:00Z') };
  const app = await createApp({ env: { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'tamtv-xmup-')), ADMIN_TOKEN: 'admin-token-for-tests', SITE_URL: 'http://tam.test', EVENTBRITE_SYNC: 'off' }, now: () => clock.t });
  await new Promise((r) => app.listen(0, r));
  t.after(() => new Promise((r) => { app.server.closeAllConnections(); app.server.close(r); }));
  const B = `http://127.0.0.1:${app.server.address().port}`;

  const home = await (await fetch(`${B}/`)).text();
  const at = home.indexOf('id="christmas-shows"');
  assert.ok(at > 0, 'the section is there');
  assert.ok(at < home.indexOf('class="hero home-hero"'), 'near the top, before the welcome');
  const section = home.slice(at, home.indexOf('</section>', at));
  const days = [...section.matchAll(/<div class="nc-date"><b>(\d+)<\/b>/g)].map((m) => Number(m[1]));
  assert.ok(days.length >= 15, `all the Christmas nights (${days.length})`);
  assert.deepEqual(days, [...days].sort((a, b) => a - b), 'in date order');
  assert.equal(days[0], 2, 'starting today');
  assert.match(section, /Big Christmas Hootenanny/);
  assert.match(section, /The MMC Christmas Shindig/);

  const feed = await (await fetch(`${B}/christmas-nights.json`)).json();
  assert.equal(feed.festival.name, 'The Best Christmas Ever');
  const dates = feed.nights.map((n) => n.date);
  assert.deepEqual(dates, [...dates].sort());
  const hoot = feed.nights.find((n) => n.date === '2026-12-04');
  assert.equal(hoot.title, 'Big Christmas Hootenanny');
  assert.match(hoot.url, /^https?:\/\//);
  for (const n of feed.nights) assert.deepEqual(Object.keys(n).sort(), ['date', 'festival', 'free', 'from', 'times', 'title', 'url', 'weekday']);

  // after the festival, the section goes
  clock.t = Date.parse('2027-01-05T12:00:00Z');
  assert.doesNotMatch(await (await fetch(`${B}/`)).text(), /id="christmas-shows"/);
  assert.deepEqual((await (await fetch(`${B}/christmas-nights.json`)).json()).nights, []);
});
