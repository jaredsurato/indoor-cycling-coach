// Look for a repeated, louder phrase after a quieter passage. This estimates
// a musical section from sound alone; a rider's chorus marker takes precedence.
export function estimateChorus(samples, rate) {
  const hop = Math.round(rate / 2);
  const frames = Math.min(360, Math.floor(samples.length / hop));
  if (frames < 48) return null;
  const stride = Math.max(1, Math.floor(rate / 11025));
  const level = [], brightness = [];
  for (let frame = 0; frame < frames; frame++) {
    const start = frame * hop;
    let energy = 0, high = 0, previous = samples[start];
    for (let i = start; i < start + hop; i += stride) {
      const x = samples[i];
      energy += x * x;
      high += (x - previous) ** 2;
      previous = x;
    }
    level.push(Math.log(Math.max(energy * stride / hop, 1e-8)));
    brightness.push(Math.log(Math.max(high, 1e-8) / Math.max(energy, 1e-8) + 0.001));
  }
  const sorted = [...level].sort((a,b) => a-b);
  const floor = sorted[Math.floor(frames * .2)];
  const span = sorted[Math.floor(frames * .85)] - floor;
  if (span < .16) return null;
  const mean = (start, length) => level.slice(start,start+length).reduce((a,b) => a+b,0) / length;
  let best = 0, marker = null;
  const phrase = 12; // Compare six seconds of dynamics and timbre.
  for (let i = 12; i < Math.min(frames*.65,frames-phrase-24); i++) {
    const after = mean(i,phrase);
    const lift = Math.min(2,(after-mean(i-8,8))/span);
    if (lift < .12 || after < floor + span*.45) continue;
    let distance = Infinity;
    for (let j = i+24; j+phrase <= frames; j++) {
      let difference = 0;
      for (let k=0;k<phrase;k++) {
        difference += Math.abs(level[i+k]-level[j+k])/span + .45*Math.abs(brightness[i+k]-brightness[j+k]);
      }
      distance = Math.min(distance, difference/phrase);
    }
    if (distance > .75) continue;
    const score = lift / (.5 + distance) - i/frames*.25;
    if (score > best) { best = score; marker = i/2; }
  }
  return marker;
}

export function excerptStart(track, duration, remaining, wholeSection) {
  const chorus = track.chorus ?? track.autoChorus;
  if ((wholeSection && duration >= remaining) || !Number.isFinite(chorus) || chorus <= 0 || chorus >= duration) return 0;
  // Give the rider four bars to find the beat. Keep at least 24 seconds of music.
  const lead = track.bpm > 0 ? Math.min(16, Math.max(8, 16 * 60 / track.bpm)) : 12;
  const intro = Math.min(lead, remaining / 2);
  return Math.max(0, Math.min(chorus - intro, duration - Math.min(24,remaining)));
}
