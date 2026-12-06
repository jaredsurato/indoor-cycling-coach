export class ThreeSecondAverage {
  samples = [];

  add(value, now = performance.now()) {
    if (!Number.isFinite(value)) return;
    this.prune(now);
    this.samples.push({value, time: now});
  }

  prune(now) {
    while (this.samples.length && this.samples[0].time <= now - 3000) this.samples.shift();
  }

  read(now = performance.now()) {
    this.prune(now);
    if (!this.samples.length) return null;
    const total = this.samples.reduce((sum, sample) => sum + sample.value, 0);
    return Math.round(total / this.samples.length);
  }

  clear() { this.samples.length = 0; }
}
