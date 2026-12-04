"""Render the bundled English coach. Run with the Kokoro model directory as the argument."""

import json
from pathlib import Path
import subprocess
import sys

import numpy as np
import sherpa_onnx as sherpa
import soundfile as sf


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "voice"
model = Path(sys.argv[1]).resolve()
config = sherpa.OfflineTtsKokoroModelConfig(
    model=str(model / "model.int8.onnx"), voices=str(model / "voices.bin"),
    tokens=str(model / "tokens.txt"), data_dir=str(model / "espeak-ng-data")
)
tts = sherpa.OfflineTts(sherpa.OfflineTtsConfig(
    model=sherpa.OfflineTtsModelConfig(kokoro=config, num_threads=3)
))

program = """
import { sections } from './public/ride.js';
import { lines, countdownCue, importedVoiceLines } from './public/coach-lines.js';
const countdowns = sections.flatMap((_, i) => [30, 10].map(s => countdownCue(sections[i+1], s)));
console.log(JSON.stringify([...sections.map(s => s.cue), ...countdowns, ...Object.values(lines), ...importedVoiceLines()]));
"""
cues = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", program], cwd=ROOT))

OUT.mkdir(exist_ok=True)
index = {}
offset = 0
with sf.SoundFile(OUT / "class.flac", "w", samplerate=24000, channels=1, subtype="PCM_16") as audio:
    for text in dict.fromkeys(cues):
        generated = tts.generate(text.replace("VO₂", "V O two"), sid=0, speed=1.02)
        samples = np.asarray(generated.samples, dtype=np.float32)
        if generated.sample_rate != 24000 or not len(samples):
            raise RuntimeError("Empty voice clip for " + text)
        audible = np.flatnonzero(np.abs(samples) > 0.003)
        if not len(audible):
            raise RuntimeError("Silent clip for " + text)
        samples = samples[max(0, audible[0]-360):audible[-1]+721]
        samples *= min(2.5, 0.88 / max(0.01, np.max(np.abs(samples))))
        index[text] = [offset / 24000, len(samples) / 24000]
        audio.write(samples)
        offset += len(samples)
print("Rendered", len(cues), "class cues", flush=True)
(OUT / "index.json").write_text(json.dumps(index, indent=2) + "\n")
