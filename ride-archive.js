import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const rideId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const bounded = (v, max) => Number.isFinite(v) && v >= 0 && v <= max;
const optional = (v, max) => v === null || bounded(v, max);

export function validRide(r) {
  if (!r || typeof r.id !== 'string' || !rideId.test(r.id) || typeof r.name !== 'string' || r.name.length > 300 ||
      typeof r.started !== 'string' || r.started.length > 32 || !Number.isFinite(Date.parse(r.started)) || typeof r.demo !== 'boolean' ||
      !bounded(r.seconds, 86400) || !optional(r.ftp, 1000) ||
      !Array.isArray(r.sections) || !r.sections.length || r.sections.length > 1000 ||
      !Array.isArray(r.samples) || r.samples.length > 86401) return false;
  let duration = 0;
  for (const s of r.sections) {
    if (!s || typeof s.name !== 'string' || s.name.length > 300 || !Number.isInteger(s.seconds) ||
        s.seconds < 1 || !optional(s.ftpPercent, 500) ||
        (s.endPercent !== undefined && !bounded(s.endPercent, 500))) return false;
    duration += s.seconds;
  }
  let previous = -1;
  return duration <= 86400 && r.seconds <= duration &&
    r.samples.every(row => {
      if (!Array.isArray(row) || row.length !== 5) return false;
      const [second, watts, bpm, ftp, cut] = row;
      if (!Number.isInteger(second) || second <= previous || second > duration ||
          !optional(watts, 65535) || !optional(bpm, 65535) || !optional(ftp, 1000) ||
          !Number.isInteger(cut) || !bounded(cut, 3)) return false;
      previous = second;
      return true;
    });
}

export async function serveRides(req, res, root, path) {
  const reply = (status, data) => {
    res.writeHead(status, {'Content-Type':'application/json', 'Cache-Control':'no-store'});
    res.end(JSON.stringify(data));
  };
  const host = req.headers.host;
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ||
      (req.headers.origin && req.headers.origin !== 'http://' + host)) return reply(403, 'Use localhost.');
  try {
    if (req.method === 'GET') {
      if (path === '/api/rides') {
        let entries;
        try { entries = await readdir(root); }
        catch (error) { if (error.code === 'ENOENT') return reply(200, []); throw error; }
        const list = [];
        for (const id of entries.filter(name => rideId.test(name))) {
          list.push(JSON.parse(await readFile(join(root, id, 'summary.json'), 'utf8')));
        }
        return reply(200, list.sort((a,b) => b.started.localeCompare(a.started)));
      }
      const id = path.slice('/api/rides/'.length);
      if (!rideId.test(id)) return reply(404, 'Unknown ride.');
      return reply(200, JSON.parse(await readFile(join(root, id, 'ride.json'), 'utf8')));
    }
    if (req.method !== 'POST' || path !== '/api/rides') return reply(405, 'Unsupported request.');
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return reply(415, 'Expected JSON.');
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 6 * 1024 * 1024) return reply(413, 'Ride is too large.');
      chunks.push(chunk);
    }
    let ride;
    try { ride = JSON.parse(Buffer.concat(chunks).toString()); } catch { return reply(400, 'Invalid JSON.'); }
    if (!validRide(ride)) return reply(400, 'Invalid ride.');
    const {id, name, started, demo, seconds} = ride;
    await mkdir(root, {recursive:true});
    const pending = await mkdtemp(join(root, '.saving-'));
    try {
      await writeFile(join(pending, 'ride.json'), JSON.stringify(ride), {mode:0o600});
      await writeFile(join(pending, 'summary.json'), JSON.stringify({id,name,started,demo,seconds}), {mode:0o600});
      try { await rename(pending, join(root, id)); }
      catch (error) { if (!['ENOTEMPTY','EEXIST'].includes(error.code)) throw error; }
    } finally { await rm(pending, {recursive:true, force:true}); }
    reply(200, {id});
  } catch (error) { reply(error.code === 'ENOENT' ? 404 : 500, 'Could not access ride history.'); }
}
