// Dana Gillespie's Christmas Party video near the top of the home page until her night (Sieng, 6 Dec).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

test('the home page shows Dana’s Christmas Party video until the 16th', async (t) => {
  const clock = { t: Date.parse('2026-12-06T15:00:00Z') };
  const app = await createApp({ env: { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'tamtv-dana-')), ADMIN_TOKEN: 'admin-token-for-tests', SITE_URL: 'http://tam.test', EVENTBRITE_SYNC: 'off' }, now: () => clock.t });
  await new Promise((r) => app.listen(0, r));
  t.after(() => new Promise((r) => { app.server.closeAllConnections(); app.server.close(r); }));
  const B = `http://127.0.0.1:${app.server.address().port}`;

  const home = await (await fetch(`${B}/`)).text();
  const at = home.indexOf('id="dana-party"');
  assert.ok(at > 0 && at < home.indexOf('id="christmas-shows"'), 'near the top');
  const section = home.slice(at, home.indexOf('</section>', at));
  assert.match(section, /src="\/img\/christmas\/dana\/christmas-party\.mp4"/);
  assert.match(section, /href="https:\/\/christmas\.tam\.tv\/dana-gillespie#tickets-16"/);
  assert.doesNotMatch(section, /Gemma/, 'the guests stay a surprise');

  const v = await fetch(`${B}/img/christmas/dana/christmas-party.mp4`, { headers: { range: 'bytes=0-99' } });
  assert.equal(v.status, 206, 'iPhones can play it');

  clock.t = Date.parse('2026-12-17T12:00:00Z');
  assert.doesNotMatch(await (await fetch(`${B}/`)).text(), /id="dana-party"/, 'gone after the night');
});
