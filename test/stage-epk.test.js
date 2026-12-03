// The team can attach an act's EPK when making their page from an email (Vivian, 2 Dec: "Can you please add
// a function where i can attach their EPK?"). Team-only by default; on their page only when ticked.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

const ADMIN = 'admin-token-for-tests';
const pdf = (s = 'hello') => `data:application/pdf;base64,${Buffer.from(`%PDF-1.4\n% ${s}\n%%EOF`).toString('base64')}`;

test('an EPK goes on the page from an email: team-only, or public when ticked, and only real PDFs', async (t) => {
  const app = await createApp({ env: { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'tamtv-epk-')), ADMIN_TOKEN: ADMIN, EVENTBRITE_SYNC: 'off' } });
  await new Promise((r) => app.listen(0, r));
  t.after(() => new Promise((r) => { app.server.closeAllConnections(); app.server.close(r); }));
  const B = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (p, body) => {
    const r = await fetch(`${B}${p}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-staff-token': ADMIN }, body: body ? JSON.stringify(body) : undefined });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, type: ct, body: ct.includes('json') ? await r.json() : await r.text() };
  };
  const base = { act: 'Nayna & Dice', email: 'nayna@duo.test', bio: 'Acoustic soul.', age: '18+', live: true, send: false };

  assert.equal((await call('/api/stage/invite', { ...base, epk: 'data:application/pdf;base64,' + Buffer.from('not a pdf').toString('base64') })).status, 400);

  const r = await call('/api/stage/invite', { ...base, epk: pdf(), epkName: 'Nayna EPK.pdf' });
  assert.equal(r.status, 200);
  const epk = r.body.artist.epk;
  assert.equal(epk.name, 'Nayna EPK.pdf');
  assert.equal(epk.public, false);
  assert.match(epk.url, /^\/uploads\/epk-AR-[\w-]+-[0-9a-f]{24}\.pdf$/);
  const file = await fetch(B + epk.url);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'application/pdf');

  const slug = r.body.artist.slug;
  assert.doesNotMatch((await call(`/stage/${slug}`)).body, /Press kit/, 'team-only by default');

  // the same email again, ticked public: added to the existing page
  const r2 = await call('/api/stage/invite', { ...base, epk: pdf('v2'), epkPublic: true });
  assert.equal(r2.body.artist.id, r.body.artist.id);
  assert.equal(r2.body.artist.epk.public, true);
  const page = (await call(`/stage/${slug}`)).body;
  assert.match(page, /Press kit \(EPK\)/);
  assert.ok(page.includes(r2.body.artist.epk.url));
});
