// A page made from an act's email and EPK starts full: Claude writes the story from the press kit, and lines
// written to TAM ("Let me know if it's a fit for TAM…") never reach the page (Vivian, 27 Dec: Sara's page
// "contains no information"; "can we also remove 'Let me know if it's a fit for TAM…'").

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { fansOnly } from '../src/services/artist-writer.js';

const ADMIN = 'admin-token-for-tests';
const pdf = (s = 'press kit') => `data:application/pdf;base64,${Buffer.from(`%PDF-1.4\n% ${s}\n%%EOF`).toString('base64')}`;
const PITCHED = 'Soulful singer-songwriter from South London. Let me know if it’s a fit for TAM and if you have any upcoming opportunities starting from January 2027.';

test('fansOnly keeps the story and drops lines written to the venue and contact details', () => {
  assert.equal(fansOnly(PITCHED), 'Soulful singer-songwriter from South London.');
  assert.equal(fansOnly('Her EP came out in May.\n\nI’d love to play at TAM! Call 07700 900123.\n\nShe tours with a trio.'), 'Her EP came out in May.\n\nShe tours with a trio.');
});

test('a page made with an EPK is written from it; the team can write it again from /stage/manage', async (t) => {
  const app = await createApp({ env: { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'tamtv-epkw-')), ADMIN_TOKEN: ADMIN, EVENTBRITE_SYNC: 'off' } });
  await new Promise((r) => app.listen(0, r));
  t.after(() => new Promise((r) => { app.server.closeAllConnections(); app.server.close(r); }));
  const B = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (p, body) => {
    const r = await fetch(`${B}${p}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-staff-token': ADMIN }, body: body ? JSON.stringify(body) : undefined });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
  };

  // without the writer (no API key), the pitch line still never reaches the page
  const plain = await call('/api/stage/invite', { act: 'Sara Example', email: 'sara@artist.test', bio: PITCHED, age: '18+', live: true, send: false });
  assert.equal(plain.status, 200);
  assert.equal(plain.body.artist.bio, 'Soulful singer-songwriter from South London.');

  // with the writer: it gets the EPK's bytes and what the team typed
  const seen = [];
  app.ctx.artistWriter = { enabled: () => true, draft: async (x) => { seen.push(x); return { plays: 'Soul singer and guitarist', from: 'Peckham, London', bio: `Story ${seen.length}: warm, honest soul, written for fans.`.padEnd(120, ' ') + 'End.', links: ['https://open.spotify.com/artist/abc', 'http://not-https.test'] }; } };
  const r = await call('/api/stage/invite', { act: 'Kemi Example', email: 'kemi@artist.test', age: '18+', live: true, send: false, epk: pdf('Kemi'), epkName: 'Kemi EPK.pdf', note: 'Great at the open mic' });
  assert.equal(r.status, 200);
  const a = r.body.artist;
  assert.equal(seen.length, 1);
  assert.ok(Buffer.isBuffer(seen[0].pdf) && /% Kemi/.test(seen[0].pdf.toString()), 'the writer reads the saved EPK');
  assert.equal(seen[0].notes, 'Great at the open mic');
  assert.match(a.bio, /^Story 1/);
  assert.equal(a.plays, 'Soul singer and guitarist');
  assert.equal(a.from, 'Peckham, London');
  assert.deepEqual(a.links, ['https://open.spotify.com/artist/abc']);
  const page = (await call(`/stage/${a.slug}`)).body;
  assert.match(page, /Story 1: warm, honest soul/);

  // what the team typed wins over the draft for plays and where from
  const typed = await call('/api/stage/invite', { act: 'Tolu Example', email: 'tolu@artist.test', plays: 'Afro-folk', from: 'Lewisham', age: '18+', send: false, epk: pdf() });
  assert.equal(typed.body.artist.plays, 'Afro-folk');
  assert.equal(typed.body.artist.from, 'Lewisham');

  // Sara's page, made before this: "Write it from their EPK" on the A&R board replaces the bio
  const id = plain.body.artist.id;
  assert.equal((await call(`/api/stage/manage/${id}`, { action: 'write' })).status, 200, 'a bio alone can be rewritten for fans');
  const again = await call('/api/stage/invite', { email: 'sara@artist.test', age: '18+', send: false, epk: pdf('Sara') });
  assert.equal(again.status, 200);
  const w = await call(`/api/stage/manage/${id}`, { action: 'write' });
  assert.equal(w.status, 200);
  assert.match(w.body.artist.bio, /^Story 5/); // adding the EPK wrote it once (story 4); the button wrote it again
  assert.match(seen.at(-1).pdf.toString(), /% Sara/);
  assert.match(w.body.artist.decisions.at(-1).message, /from their EPK/);

  // the writer failing never stops a page being made
  app.ctx.artistWriter = { enabled: () => true, draft: async () => { throw new Error('down'); } };
  const ok = await call('/api/stage/invite', { act: 'Ade Example', email: 'ade@artist.test', age: '18+', send: false, epk: pdf() });
  assert.equal(ok.status, 200);

  // and a page with no story yet still invites fans to pledge
  const empty = (await call('/api/stage/invite', { act: 'Bo Example', email: 'bo@artist.test', plays: 'Jazz pianist', age: '18+', live: true, send: false })).body.artist;
  assert.match((await call(`/stage/${empty.slug}`)).body, /is new on the TAM Stage[\s\S]*brings their show at TAM closer/);
});
