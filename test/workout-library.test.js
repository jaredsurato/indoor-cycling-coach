import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { serveWorkouts } from '../workout-library.js';

async function request(root, body, headers = {}) {
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
  req.method = body ? 'POST' : 'GET';
  req.headers = {host: 'localhost:4173', 'content-type': 'application/json', ...headers};
  const result = {writeHead(code) { this.status = code; }, end(data) { this.body = JSON.parse(data); }};
  await serveWorkouts(req, result, root);
  return result;
}

test('the library publishes complete ZWO files and deduplicates concurrent copies', async t => {
  const root = await mkdtemp(join(tmpdir(), 'cycling-coach-library-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const record = {filename: 'Intervals.zwo', xml: '<workout_file><workout><FreeRide Duration="30"/></workout></workout_file>'};
  const [first, copy] = await Promise.all([request(root, record), request(root, {...record, filename: 'Copy.zwo'})]);
  assert.equal(first.status, 200);
  assert.deepEqual(first.body, copy.body);
  const other = await request(root, {...record, xml: record.xml.replace('30', '40')});
  assert.notEqual(first.body.id, other.body.id);
  const {body} = await request(root);
  assert.equal(body.length, 2);
  for (const file of body) assert.equal(await readFile(join(root, file.id, file.filename), 'utf8'), file.xml);
  assert.equal((await request(root, {...record, filename: '../bad.zwo'})).status, 400);
  assert.equal((await request(root, {...record, xml: 'x'.repeat(512*1024+1)})).status, 413);
  assert.equal((await request(root, record, {origin: 'http://elsewhere.test'})).status, 403);
});
