// A light Warhol touch on the home page through January (Vivian, 28 Dec: "Yes the studio version is better
// and I think a light touch for now as we are not focusing our programs fully on Bowie anyway").

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

async function home(at) {
  const app = await createApp({ env: { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'tamtv-pop-')), ADMIN_TOKEN: 'admin-token-for-tests', SITE_URL: 'http://tam.test', EVENTBRITE_SYNC: 'off' }, now: () => Date.parse(at) });
  await new Promise((r) => app.listen(0, r));
  try {
    return await (await fetch(`http://127.0.0.1:${app.server.address().port}/`)).text();
  } finally {
    app.server.closeAllConnections();
    await new Promise((r) => app.server.close(r));
  }
}

test('the Andy Warhol band shows on the home page in January only', async () => {
  const jan = await home('2027-01-08T12:00:00Z');
  assert.match(jan, /class="pop-band"/);
  assert.match(jan, /<body class="pop">/);
  assert.match(jan, /The song David Bowie wrote for Dana Gillespie/);
  assert.match(jan, /data-play-song/);
  assert.match(jan, /data-youtube="jVXxNIpPhos"/, 'the player plays the studio version');
  assert.equal((jan.match(/class="pop-print /g) || []).length, 4, 'four screen-print panels');

  for (const at of ['2026-12-20T12:00:00Z', '2027-02-01T12:00:00Z']) {
    const off = await home(at);
    assert.doesNotMatch(off, /pop-band/, `no Warhol band on ${at.slice(0, 10)}`);
  }
});
