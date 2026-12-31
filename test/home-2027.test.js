// The home page in 2027 leads with TAM's regular weekly nights, each shown once, then the one-off nights,
// with the dates Sieng announced (Ziggy 55 on 12 Feb, Dana's Valentine on 13 Feb) until they're listed
// (Sieng, 29 Dec: "the tam homepage and menus should focus on 2027. Focusing on core weekly events";
// Vivian, 29 Dec: "minimise the number of steps").

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

async function start(at) {
  const clock = { t: Date.parse(at) };
  const app = await createApp({ env: { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'tamtv-home27-')), ADMIN_TOKEN: 'x-admin-token-for-tests', SITE_URL: 'http://tam.test', EVENTBRITE_SYNC: 'off' }, now: () => clock.t });
  await new Promise((r) => app.listen(0, r));
  const B = `http://127.0.0.1:${app.server.address().port}`;
  return { get: async (p) => (await fetch(`${B}${p}`)).text(), close: () => new Promise((r) => { app.server.closeAllConnections(); app.server.close(r); }) };
}

const section = (page, label) => {
  const i = page.indexOf(label);
  if (i < 0) return '';
  const end = page.indexOf('</section>', i);
  return page.slice(i, end);
};
const titles = (part) => [...part.matchAll(/<h3>([^<]*)<\/h3>/g)].map((m) => m[1]);

test('each weekly night shows once on the home page, then the special nights', async (t) => {
  const s = await start('2027-01-07T12:00:00Z');
  t.after(s.close);
  const home = await s.get('/');
  const weekly = titles(section(home, 'Every week at TAM'));
  assert.ok(weekly.length > 0, 'a weekly row');
  assert.equal(new Set(weekly).size, weekly.length, `no night twice: ${weekly.join(' | ')}`);
  const special = section(home, 'One night only');
  assert.match(special, /Ziggy 55/);
  assert.match(special, /Dana’s Valentine/);
  assert.ok(special.indexOf('Ziggy 55') < special.indexOf('Dana’s Valentine'), 'in date order');
  assert.doesNotMatch(home, /<h2 class="chrome">Coming up<\/h2>/, 'the old repeating grid is gone');
});

test('an announced date leaves the home page once it has passed', async (t) => {
  const s = await start('2027-02-14T12:00:00Z');
  t.after(s.close);
  const home = await s.get('/');
  assert.doesNotMatch(home, /Ziggy 55|Dana’s Valentine/);
});
