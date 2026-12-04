import test from 'node:test';
import assert from 'node:assert/strict';
import { sections, position, duration, trackScore } from '../public/ride.js';
import { indoorBikeData, loadCommand, Trainer } from '../public/trainer.js';
import { estimateTempo } from '../public/music.js';

test('the 20-minute ride changes sections at their boundaries', () => {
  assert.equal(duration,1200);
  assert.equal(position(179.99).index,0);
  assert.equal(position(180).within,0);
  assert.equal(position(180).index,1);
  assert.equal(position(1200).within,sections.at(-1).seconds);
});
test('cadence and signed power follow optional telemetry fields', () => {
  const bytes = Uint8Array.from([0x7f,0, 0,0, 161,0, 0,0, 0,0,0, 0,0, 251,255]);
  assert.deepEqual(indoorBikeData(new DataView(bytes.buffer)), { rpm:80.5, watts:-5 });
  assert.deepEqual(indoorBikeData(new DataView(Uint8Array.from([0,0,0,0]).buffer)), {});
});
test('load commands use little-endian grade or the reported brake step', () => {
  assert.deepEqual([...loadCommand('grade',7)],[17,0,0,94,1,40,51]);
  assert.deepEqual([...loadCommand('resistance',5,{min:20,max:1020,step:5})],[4,145,0]);
});
test('tempo detection recovers a click track and leaves silence untagged', () => {
  const samples = new Float32Array(1000*25);
  assert.equal(estimateTempo(samples,1000),0);
  for(let i=0;i<samples.length;i+=500) samples.fill(1,i,i+10);
  assert.equal(estimateTempo(samples,1000),120);
});
test('music selection uses both half-time cadence and the chosen mood', () => {
  const section=sections[2];
  assert.ok(trackScore({bpm:140,vibe:'Climb'},section) < trackScore({bpm:70,vibe:'Easy'},section));
});
test('trainer waits for matching confirmations and reports control denial', async () => {
  const trainer=new Trainer(()=>{},()=>{});
  trainer.device={gatt:{connected:true}};
  const writes=[];
  trainer.point={writeValueWithResponse: async bytes=>{ writes.push(bytes[0]); }};
  const reply=(op,code)=>trainer.response(new DataView(Uint8Array.from([128,op,code]).buffer));
  const first=trainer.command([0]), second=trainer.command([7]);
  await new Promise(r=>setImmediate(r)); reply(7,1);
  assert.deepEqual(writes,[0]);
  reply(0,1); await first; await new Promise(r=>setImmediate(r));
  assert.deepEqual(writes,[0,7]); reply(7,5);
  await assert.rejects(second,/declined/);
});

test('FTP targets follow the class plan and use the trainer’s watt increments', async () => {
  const { supportedWatts } = await import('../public/trainer.js');
  assert.deepEqual(sections.map(s => supportedWatts(200 * s.ftpPercent / 100)), [100, 140, 160, 100, 180, 90]);
  const range = { min: 21, max: 214, step: 5 };
  assert.deepEqual([0, 108, 999].map(w => supportedWatts(w, range)), [21, 106, 211]);
});
test('ERG commands encode target watts, and a power-only trainer unloads before pausing', async () => {
  const trainer = new Trainer(() => {}, () => {});
  trainer.powerRange = { min: 20, max: 800, step: 5 };
  const packets = [];
  trainer.command = async bytes => packets.push([...bytes]);
  await trainer.setPower(302);
  await trainer.rest();
  assert.deepEqual(packets, [[5,44,1], [5,20,0], [8,2]]);
});

test('an excerpt leads into the chorus, while a whole-section song uses its intro', async () => {
  const { excerptStart } = await import('../public/chorus.js');
  const track = { bpm: 80, chorus: null, autoChorus: 60 };
  assert.equal(excerptStart(track, 180, 180, true), 0);
  assert.equal(excerptStart(track, 179, 180, true), 48);
  assert.equal(excerptStart(track, 180, 8, false), 56);
  assert.equal(excerptStart({ ...track, chorus: 40 }, 179, 180, true), 28);
  assert.equal(excerptStart({ ...track, chorus: 0 }, 179, 180, true), 0);
  assert.equal(excerptStart({ bpm: 80 }, 179, 180, true), 0);
});

test('chorus estimate finds a repeated lift and leaves silent tracks unmarked', async () => {
  const { estimateChorus } = await import('../public/chorus.js');
  const rate = 1000, samples = new Float32Array(60 * rate);
  assert.equal(estimateChorus(samples,rate),null);
  for(let i=0;i<samples.length;i++) {
    const t=i/rate, hook=(t>=15 && t<24)||(t>=40 && t<49);
    samples[i]=(hook ? .6 : .12)*Math.sin(2*Math.PI*50*t);
  }
  assert.ok(Math.abs(estimateChorus(samples,rate)-15)<=1);
});

test('tempo and mood weight the draw without binding songs to named sections', async () => {
  const { pickTrack } = await import('../public/music.js');
  const tracks = [{bpm:80,vibe:'Easy',section:'Warm-up'}, {bpm:160,vibe:'Easy',section:'Recovery'}];
  assert.equal(trackScore(tracks[0],sections[0]),trackScore(tracks[1],sections[0]));
  assert.equal(pickTrack(tracks,sections[0],()=>0),tracks[0]);
  assert.equal(pickTrack(tracks,sections[0],()=>.99),tracks[1]);
});
