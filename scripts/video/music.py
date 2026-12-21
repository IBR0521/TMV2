"""
A quiet music bed for the explainer, made here from sine waves: nothing
downloaded, nothing to license or credit.

  ~/.cache/truckmates/video-venv/bin/python scripts/video/music.py   # -> out/video/music.wav

D major, I-vi-IV-V at 100 beats a minute: a soft pad, a plucked eighth-note
arpeggio and a low root. render.mjs plays it well under the voice.
"""

from pathlib import Path

import numpy as np
import soundfile as sf

RATE = 48000
SECONDS = 46.0
BPM = 100
BEAT = 60 / BPM
OUT = Path(__file__).resolve().parents[2] / "out" / "video" / "music.wav"

def hz(midi: float) -> float:
    return 440.0 * 2 ** ((midi - 69) / 12)

# D, Bm, G, A — two bars each.
CHORDS = [[50, 57, 62, 66], [47, 54, 59, 62], [43, 50, 55, 59], [45, 52, 57, 61]]
BARS_PER_CHORD = 2

def main() -> None:
    n = int(SECONDS * RATE)
    t = np.arange(n) / RATE
    mix = np.zeros(n)
    chord_len = BARS_PER_CHORD * 4 * BEAT

    k = 0
    start = 0.0
    while start < SECONDS:
        notes = CHORDS[k % len(CHORDS)]
        a, b = int(start * RATE), min(int((start + chord_len + 1.2) * RATE), n)
        seg = t[a:b] - start
        # pad: soft attack, long release, a little detune for width
        env = np.minimum(seg / 0.9, 1.0) * np.clip((chord_len + 1.2 - seg) / 1.2, 0, 1)
        for m in notes[1:]:
            f = hz(m + 12)
            mix[a:b] += 0.05 * env * (np.sin(2 * np.pi * f * seg) + 0.6 * np.sin(2 * np.pi * f * 1.004 * seg) + 0.15 * np.sin(4 * np.pi * f * seg))
        # bass: the root, under every bar
        f = hz(notes[0] - 12)
        mix[a:b] += 0.11 * env * np.sin(2 * np.pi * f * seg)
        # pluck: eighth notes up and down the chord
        pattern = [notes[1] + 12, notes[2] + 12, notes[3] + 12, notes[2] + 24, notes[3] + 12, notes[2] + 12, notes[1] + 12, notes[2] + 12]
        steps = int(chord_len / (BEAT / 2))
        for i in range(steps):
            on = start + i * BEAT / 2
            pa = int(on * RATE)
            pb = min(pa + int(1.2 * RATE), n)
            if pa >= n:
                break
            ps = t[pa:pb] - on
            f = hz(pattern[i % len(pattern)])
            accent = 1.0 if i % 2 == 0 else 0.7
            mix[pa:pb] += 0.07 * accent * np.exp(-ps * 5.5) * (np.sin(2 * np.pi * f * ps) + 0.25 * np.sin(4 * np.pi * f * ps)) * np.minimum(ps / 0.004, 1)
        start += chord_len
        k += 1

    # warm it: a gentle one-pole low-pass
    out = np.empty_like(mix)
    y, alpha = 0.0, 0.25
    for i, x in enumerate(mix):
        y += alpha * (x - y)
        out[i] = y
    out *= np.clip((SECONDS - t) / 2.5, 0, 1)
    out /= np.max(np.abs(out)) / 0.89
    OUT.parent.mkdir(parents=True, exist_ok=True)
    sf.write(OUT, np.stack([out, out], axis=1), RATE)
    print(OUT)

if __name__ == "__main__":
    main()
