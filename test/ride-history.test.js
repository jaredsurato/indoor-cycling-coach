import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { serveRides } from '../ride-archive.js';
import { rideStats } from '../public/ride-history.js';

test('ride summaries count zero watts and use only available sensor seconds', () => {
  const samples = [[0,0,null,200,0],[1,160,120,200,0],[20,null,140,200,3],[21,200,null,null,0]];
  assert.deepEqual(rideStats(samples), {power:120, heart:130, secondsInZone:[1,0,1,0,0,0,0]});
});

test('a retried ride save yields one summary and a readable graph', async t => {
  const root = await mkdtemp(join(tmpdir(),'coach-rides-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const ride = {id:randomUUID(), started:new Date().toISOString(), demo:false, name:'Test',
    seconds:10, ftp:200, sections:[{name:'Easy',seconds:12,ftpPercent:45}], samples:[[0,90,null,200,0]]};
  async function request(path, body) {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    req.method = body ? 'POST' : 'GET';
    req.headers = {host:'localhost','content-type':'application/json'};
    const res = {writeHead(s){this.status=s;}, end(data){this.body=JSON.parse(data);}};
    await serveRides(req,res,root,path);
    return res;
  }
  const path = '/api/rides';
  const responses = await Promise.all([request(path,ride),request(path,ride)]);
  assert.deepEqual(responses.map(r=>r.status),[200,200]);
  assert.equal((await request(path)).body.length,1);
  assert.deepEqual((await request(path+'/'+ride.id)).body,ride);
  assert.equal((await request(path,{...ride,id:'../elsewhere'})).status,400);
});
