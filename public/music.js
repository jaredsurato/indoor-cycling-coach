import { estimateChorus, excerptStart } from './chorus.js';
import { trackScore } from './ride.js';

export function estimateTempo(samples, sampleRate) {
  // Measure energy rises in 10 ms windows, then compare repeated onset patterns.
  const hop = Math.max(1, Math.round(sampleRate / 100));
  const length = Math.floor(samples.length / hop);
  const onsets = new Float32Array(length);
  let previous = 0;
  for (let i = 0; i < length; i++) {
    let energy = 0;
    for (let j = 0; j < hop; j += 4) energy += samples[i * hop + j] ** 2;
    const logEnergy = Math.log1p(energy);
    onsets[i] = Math.max(0, logEnergy - previous);
    previous = logEnergy;
  }
  let best = 0, bestLag = 0;
  for (let lag = 32; lag <= 92; lag++) {
    let dot = 0, a = 0, b = 0;
    for (let i = lag; i < length; i++) {
      dot += onsets[i] * onsets[i-lag];
      a += onsets[i] ** 2;
      b += onsets[i-lag] ** 2;
    }
    const score = dot / (Math.sqrt(a*b) || 1);
    if (score > best) { best = score; bestLag = lag; }
  }
  return best > 0.12 ? Math.round(60 * sampleRate / (hop * bestLag)) : 0;
}

function openLibrary() {
  return new Promise((resolve,reject) => {
    const request = indexedDB.open('cycling-coach-music',1);
    request.onupgradeneeded = () => request.result.createObjectStore('songs', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function storeAction(action, value) {
  const db = await openLibrary();
  try {
    return await new Promise((resolve,reject) => {
      const transaction = db.transaction('songs', action === 'getAll' ? 'readonly' : 'readwrite');
      const request = transaction.objectStore('songs')[action](...(value === undefined ? [] : [value]));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally { db.close(); }
}

export function pickTrack(tracks, section, random = Math.random) {
  // Even a less exact tempo match gets a turn. Closer matches get more weight.
  const weights = tracks.map(track => 1 / (1 + trackScore(track, section) / 8) ** 2);
  let draw = random() * weights.reduce((a,b) => a+b,0);
  for (let i=0; i<tracks.length; i++) {
    draw -= weights[i];
    if (draw < 0) return tracks[i];
  }
  return tracks.at(-1);
}

export class Music {
  constructor(report, remaining, onChange) {
    this.report = report;
    this.remaining = remaining;
    this.onChange = onChange;
    this.used = new Set();
    this.generation = 0;
    this.tracks = [];
    this.volume = .65;
    this.decks = [this.createDeck(), this.createDeck()];
    this.active = this.decks[0];
    this.outgoing = null;
  }

  get audio() { return this.active.audio; }
  get current() { return this.active.track; }

  createDeck() {
    const audio = new Audio();
    const deck = { audio, track: null, gain: 0, url: null };
    audio.preload = 'auto';
    audio.volume = 0;
    audio.onloadedmetadata = () => { if (deck === this.active) this.play(); };
    audio.onplaying = () => {
      if (deck !== this.active || !this.playing) return;
      this.startFade();
      this.onChange();
    };
    audio.onpause = () => { if (deck === this.active) this.onChange(); };
    audio.onended = () => {
      if (deck === this.active && this.playing && this.remaining(this.section) > 2) this.select(this.section, true);
    };
    audio.onerror = () => {
      if (deck === this.active && deck.track) {
        this.report('Could not play this track. Check the audio file and try again.');
        this.onChange();
      }
    };
    return deck;
  }

  setVolume(volume) {
    this.volume = volume;
    for (const deck of this.decks) deck.audio.volume = volume * deck.gain;
  }

  release(deck) {
    deck.track = null;
    deck.gain = 0;
    deck.audio.volume = 0;
    deck.audio.pause();
    if (deck.audio.hasAttribute('src')) {
      deck.audio.removeAttribute('src');
      deck.audio.load();
    }
    if (deck.url) URL.revokeObjectURL(deck.url);
    deck.url = null;
  }

  cancelFade() {
    clearInterval(this.fadeTimer);
    this.fadeTimer = null;
  }

  finishFade() {
    this.cancelFade();
    if (this.outgoing) this.release(this.outgoing);
    this.outgoing = null;
    this.active.gain = 1;
    this.setVolume(this.volume);
  }

  startFade() {
    if (!this.outgoing || this.fadeTimer) return;
    const previous = this.outgoing;
    const tail = previous.audio.duration - previous.audio.currentTime;
    if (previous.audio.paused || !(tail > 0)) { this.finishFade(); return; }
    const seconds = Math.min(4, tail);
    const start = this.audio.currentTime;
    const initialGain = previous.gain;
    // Use the incoming media clock so buffering cannot fade out the old track early.
    this.fadeTimer = setInterval(() => {
      const progress = Math.max(0, (this.audio.currentTime - start) / seconds);
      if (progress >= 1 || previous.audio.ended) { this.finishFade(); return; }
      const angle = progress * Math.PI / 2;
      this.active.gain = Math.sin(angle);
      previous.gain = initialGain * Math.cos(angle);
      this.setVolume(this.volume);
    }, 40);
  }
  async load() {
    // Static hosts can omit the Mac's personal soundtrack.
    const soundtrack = fetch('/personal-music/playlist.json')
      .then(response => response.ok ? response.json() : [])
      .catch(() => []);
    const [songs, saved] = await Promise.all([soundtrack, storeAction('getAll')]);
    const overrides = new Map(saved.map(track => [track.id, track]));
    this.tracks = saved.filter(track => track.file);
    for (const song of songs) {
      const edit = overrides.get(song.id);
      if (!edit?.hidden) this.tracks.push({ ...song, ...edit });
    }
  }
  async remove(track) {
    if (track.src) await storeAction('put', { id: track.id, hidden: true });
    else await storeAction('delete', track.id);
    this.tracks = this.tracks.filter(other => other !== track);
  }
  async add(file, context) {
    const id = file.name + '/' + file.size + '/' + file.lastModified;
    if (this.tracks.some(t => t.id === id)) return;
    const buffer = await context.decodeAudioData(await file.arrayBuffer());
    const samples = buffer.getChannelData(0);
    const offset = Math.floor(Math.min(15, buffer.duration * 0.15) * buffer.sampleRate);
    const bpm = estimateTempo(samples.subarray(offset,offset + buffer.sampleRate * 35), buffer.sampleRate);
    const track = { id, name: file.name.replace(/\.[^.]+$/,''), file, bpm, vibe: 'Any', chorus: null, autoChorus: estimateChorus(samples, buffer.sampleRate), duration: buffer.duration };
    this.tracks.push(track);
    await storeAction('put', track);
  }
  async startOffset(track, duration, remaining, wholeSection) {
    // Older browser imports predate chorus estimates. Analyze one only if a
    // short excerpt needs it; keep the result for later selections.
    if (track.file && (!wholeSection || duration < remaining) && track.chorus == null && track.autoChorus === undefined) {
      let context;
      try {
        context = new AudioContext({ sampleRate: 16000 });
        const buffer = await context.decodeAudioData(await track.file.arrayBuffer());
        track.autoChorus = estimateChorus(buffer.getChannelData(0), buffer.sampleRate);
      } catch { track.autoChorus = null; }
      finally { if (context) await context.close(); }
    }
    return excerptStart(track, duration, remaining, wholeSection);
  }
  async play() {
    if (!this.playing || !this.current || this.audio.readyState < 1) return;
    const generation = this.generation;
    try {
      if (!this.started) {
        this.offset ??= this.startOffset(this.current, this.audio.duration, this.remaining(this.section), this.wholeSection);
        const offset = await this.offset;
        if (generation !== this.generation || !this.playing) return;
        if (!this.started) {
          this.audio.currentTime = offset;
          this.started = true;
        }
      }
      await this.audio.play();
    } catch (e) {
      if (generation === this.generation && e.name !== 'AbortError') this.report('Music paused. Tap Resume music to play this track.');
    }
  }
  select(section, advance = false) {
    const eligible = this.tracks.filter(track => track.vibe !== 'Easy');
    const sameMusic = this.section === section || (section.musicGroup && this.section?.musicGroup === section.musicGroup);
    const resume = sameMusic && eligible.includes(this.current) && !advance && !this.audio.ended;
    this.section = section;
    this.playing = true;
    if (resume) { this.play(); return; }
    if (!eligible.length) {
      this.reset();
      if (this.tracks.length) this.report('All songs are tagged Easy. Choose Drive, Climb, or Any to play one in class.');
      this.onChange();
      return;
    }
    const pool = eligible.filter(track => eligible.length === 1 || track !== this.current);
    let candidates = pool.filter(track => !this.used.has(track.id));
    if (!candidates.length) { this.used.clear(); candidates = pool; }
    const track = pickTrack(candidates, section);
    this.used.add(track.id);
    if (track === this.current && !this.audio.ended && !advance) { this.play(); return; }
    this.cancelFade();
    // On a second skip, keep the louder player while its replacement loads.
    const audible = this.decks.filter(deck => !deck.audio.paused && deck.gain > 0);
    this.outgoing = audible.sort((a,b) => b.gain - a.gain)[0] ?? null;
    this.active = this.decks.find(deck => deck !== this.outgoing);
    this.generation++;
    this.started = false;
    this.offset = null;
    for (const deck of this.decks) if (deck !== this.outgoing) this.release(deck);
    this.active.track = track;
    this.active.gain = this.outgoing ? 0 : 1;
    this.setVolume(this.volume);
    this.wholeSection = !advance && this.remaining(section) >= section.seconds - 1;
    if (track.file) this.active.url = URL.createObjectURL(track.file);
    this.audio.src = this.active.url || track.src;
    this.audio.load();
    this.onChange();
  }

  pause() {
    this.playing = false;
    this.active.audio.pause();
    this.finishFade();
  }

  reset() {
    this.pause();
    this.generation++;
    this.release(this.active);
    this.used.clear();
    this.section = null;
  }
}
