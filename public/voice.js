async function getAsset(name) {
  const response = await fetch('/voice/' + name);
  if (!response.ok) throw new Error('Voice file unavailable.');
  return response;
}

export class CoachVoice {
  constructor(onVolume, onFinish, report) {
    this.onVolume = onVolume;
    this.onFinish = onFinish;
    this.report = report;
    this.source = null;
    this.sequence = 0;
    this.volume = 1;
    this.active = false;
  }

  setVolume(value) {
    this.volume = value;
    if (this.gain) this.gain.gain.value = value;
  }

  // Unlock on the start button, before asynchronous trainer pairing or commands.
  unlock() {
    if (!window.AudioContext) return;
    try {
      this.context ??= new AudioContext({ sampleRate: 24000 });
      if (this.context.state === 'suspended') this.context.resume().catch(() => {});
    } catch { /* A device without Web Audio can use its speech voice. */ }
  }

  stop() {
    this.sequence++;
    if (this.source) {
      this.source.onended = null;
      this.source.stop();
      this.source.disconnect();
      this.source = null;
    }
    if (this.utterance) {
      this.utterance = null;
      window.speechSynthesis.cancel();
    }
    this.active = false;
    this.onVolume(false);
    this.onFinish();
  }

  async play(text) {
    this.stop();
    const sequence = this.sequence;
    this.active = true;
    try {
      this.unlock();
      if (!this.context || this.context.state !== 'running') {
        if (!this.context) throw new Error();
        await this.context.resume();
      }
      this.index ??= getAsset('index.json').then(r => r.json())
        .catch(error => { this.index = null; throw error; });
      const clip = (await this.index)[text];
      if (!clip) throw new Error('Missing cue.');
      this.buffer ??= getAsset('class.flac').then(r => r.arrayBuffer())
        .then(bytes => this.context.decodeAudioData(bytes))
        .catch(error => { this.buffer = null; throw error; });
      const audio = await this.buffer;
      if (sequence !== this.sequence) return;
      const source = this.context.createBufferSource();
      source.buffer = audio;
      if (!this.gain) {
        this.gain = this.context.createGain();
        this.gain.connect(this.context.destination);
      }
      this.gain.gain.value = this.volume;
      source.connect(this.gain);
      source.onended = () => { if (sequence === this.sequence) this.stop(); };
      this.source = source;
      this.onVolume(true);
      source.start(0, clip[0], clip[1]);
    } catch {
      if (sequence !== this.sequence) return;
      const synth = window.speechSynthesis;
      if (!synth) {
        this.stop();
        this.report('Voice audio is unavailable. Follow the cue on screen.');
        return;
      }
      const line = new SpeechSynthesisUtterance(text);
      this.utterance = line;
      line.lang = 'en-US';
      line.volume = this.volume;
      line.onstart = () => { if (sequence === this.sequence) this.onVolume(true); };
      line.onend = line.onerror = () => {
        if (sequence === this.sequence) { this.utterance = null; this.stop(); }
      };
      this.report('Using the device voice for this cue.');
      synth.speak(line);
    }
  }
}
