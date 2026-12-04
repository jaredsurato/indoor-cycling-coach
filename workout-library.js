import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { maxFileBytes } from './public/zwo.js';

function json(res, status, value) {
  res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
  res.end(JSON.stringify(value));
}

function badRequest(message, status = 400) {
  return Object.assign(new Error(message), {status});
}

async function readImport(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 6 * maxFileBytes + 4096) throw badRequest('File is too large.', 413);
    chunks.push(chunk);
  }
  let record;
  try { record = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw badRequest('Expected a workout file.'); }
  const {filename, xml} = record ?? {};
  if (typeof filename !== 'string' || !/^[^/\\\x00-\x1f]{1,250}\.zwo$/i.test(filename) ||
      Buffer.byteLength(filename) > 255 || typeof xml !== 'string' || !xml.trim()) {
    throw badRequest('Expected a named ZWO file.');
  }
  if (Buffer.byteLength(xml) > maxFileBytes) throw badRequest('File is too large.', 413);
  return {filename, xml};
}

async function save(root, filename, xml) {
  const id = createHash('sha256').update(xml).digest('hex');
  await mkdir(root, {recursive: true});
  const pending = await mkdtemp(join(root, '.import-'));
  try {
    await writeFile(join(pending, filename), xml, {mode: 0o600});
    // Publish the complete directory in one step. Identical imports share an ID.
    try { await rename(pending, join(root, id)); }
    catch (error) {
      if (error.code !== 'EEXIST' && error.code !== 'ENOTEMPTY') throw error;
    }
  } finally {
    await rm(pending, {recursive: true, force: true});
  }
  return id;
}

async function list(root) {
  let entries;
  try { entries = await readdir(root, {withFileTypes: true}); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const records = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^[a-f0-9]{64}$/.test(entry.name)) continue;
    const dir = join(root, entry.name);
    const files = await readdir(dir, {withFileTypes: true});
    const file = files.find(item => item.isFile() && /\.zwo$/i.test(item.name));
    if (file) records.push({id: entry.name, filename: file.name, xml: await readFile(join(dir, file.name), 'utf8')});
  }
  return records;
}

export async function serveWorkouts(req, res, root) {
  try {
    const host = req.headers.host;
    if (!/^(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(host) ||
        (req.headers.origin && req.headers.origin !== 'http://' + host)) {
      return json(res, 403, {error: 'Open Cycling Coach on localhost.'});
    }
    if (req.method === 'GET') return json(res, 200, await list(root));
    if (req.method !== 'POST') return json(res, 405, {error: 'Use GET or POST.'});
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
      return json(res, 415, {error: 'Expected JSON.'});
    }
    const {filename, xml} = await readImport(req);
    const id = await save(root, filename, xml);
    json(res, 200, {id});
  } catch (error) {
    json(res, error.status ?? 500, {error: error.status ? error.message : 'Could not access the workout library on disk.'});
  }
}
