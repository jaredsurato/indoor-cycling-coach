import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { serveRides } from './ride-archive.js';
import { serveWorkouts } from './workout-library.js';
import { fileURLToPath } from 'node:url';
import { extname } from 'node:path';
import { pipeline } from 'node:stream/promises';

const root = new URL('./public/', import.meta.url);
const workoutRoot = fileURLToPath(new URL('./workouts/', import.meta.url));
const rideRoot = fileURLToPath(new URL('./rides/', import.meta.url));
const musicRoot = new URL('./personal-music/', import.meta.url);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const port = Number(process.env.PORT || 4173);

async function sendSong(req, res, file) {
  const { size } = await stat(file);
  const range = req.headers.range;
  let start = 0;
  let end = size - 1;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match && (match[1] || match[2])) {
      start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
      if (match[1] && match[2]) end = Math.min(end, Number(match[2]));
    } else start = size;
    if (!Number.isSafeInteger(start) || start > end) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + size });
      return res.end();
    }
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
  }
  res.writeHead(range ? 206 : 200, {
    'Content-Type': 'audio/flac', 'Accept-Ranges': 'bytes',
    'Content-Length': end - start + 1, 'Cache-Control': 'private, max-age=86400'
  });
  if (req.method === 'HEAD') return res.end();
  await pipeline(createReadStream(file, { start, end }), res);
}
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/api/rides' || path.startsWith('/api/rides/')) return await serveRides(req, res, rideRoot, path);
    if (path === '/api/workouts') return await serveWorkouts(req, res, workoutRoot);
    if (path === '/personal-music/playlist.json') {
      let json;
      try { json = await readFile(new URL('playlist.json',musicRoot)); }
      catch (err) { if (err.code !== 'ENOENT') throw err; json = '[]'; }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(json);
    }
    const song = /^\/personal-music\/([a-f0-9]{16}\.flac)$/.exec(path);
    if (song) return await sendSong(req, res, new URL(song[1],musicRoot));
    const file = new URL('.' + (path === '/' ? '/index.html' : path), root);
    if (!file.href.startsWith(root.href)) throw new Error();
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': (types[extname(file.pathname)] || 'application/octet-stream'), 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch {
    if (res.headersSent) return res.destroy();
    res.writeHead(404);
    res.end();
  }
});
server.on('error', err => { console.error(err.message); process.exitCode = 1; });
server.listen(port, '127.0.0.1', () => console.log('Cycling Coach is ready at http://localhost:' + port));
