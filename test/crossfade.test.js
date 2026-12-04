import test from 'node:test';
import assert from 'node:assert/strict';
import { Music } from '../public/music.js';

test('section transitions overlap both tracks, respect coach volume and stop on pause', async t => {
  class TestAudio {
    paused = true;
    currentTime = 0;
    duration = 220;
    readyState = 1;
    hasAttribute() { return Boolean(this.src); }
    removeAttribute() { this.src = ''; }
    load() {}
    pause() { this.paused = true; }
    async play() { this.paused = false; this.onplaying(); }
  }
  const prior = globalThis.Audio;
  globalThis.Audio = TestAudio;
  t.after(() => { if (prior) globalThis.Audio = prior; else delete globalThis.Audio; });
  const music = new Music(() => {}, () => 180, () => {});
  t.after(() => music.reset());
  const section = { seconds:180, rpm:[75,85], vibe:'Easy' };
  music.tracks = ['Easy','Drive','Climb'].map((vibe,id) => ({id,vibe,bpm:80,src:'song-'+id}));
  music.select(section);
  await music.play();
  const first = music.audio;
  assert.notEqual(music.current.vibe,'Easy');
  music.select({...section});
  assert.notEqual(music.current.vibe,'Easy');
  assert.equal(first.paused,false);
  assert.equal(music.audio.volume,0);
  await music.play();
  music.audio.currentTime = 2;
  await new Promise(resolve=>setTimeout(resolve,60));
  music.setVolume(.19);
  for (const deck of music.decks) assert.ok(Math.abs(deck.audio.volume - .19 * Math.SQRT1_2) < .001);
  music.audio.currentTime = 4.1;
  await new Promise(resolve=>setTimeout(resolve,60));
  assert.equal(first.paused,true);
  assert.equal(music.audio.volume,.19);
  music.select({...section});
  await music.play();
  music.pause();
  assert.ok(music.decks.every(deck=>deck.audio.paused));
  assert.equal(music.fadeTimer,null);
});
