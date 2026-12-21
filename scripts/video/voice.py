"""
The explainer's voice, read by Kokoro on this Mac (free, nothing leaves it).

  ~/.cache/truckmates/video-venv/bin/python scripts/video/voice.py [voice]

Reads LINES from scripts/video/script.json, writes one WAV per line to
out/video/voice/, and out/video/voice/timing.json with each line's length in
seconds. The render script places the scenes by that file, so a change to the
words moves the pictures with them.

The text a line is *spoken* as can differ from how it is *shown*: "say" is
what Kokoro reads (spelled so it pronounces it right), "text" is the caption.
"""

import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from kokoro import KPipeline

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "out" / "video" / "voice"
RATE = 24000

def main() -> None:
    script = json.loads((Path(__file__).parent / "script.json").read_text())
    voice = sys.argv[1] if len(sys.argv) > 1 else script["voice"]
    speed = script.get("speed", 1.0)
    OUT.mkdir(parents=True, exist_ok=True)
    pipe = KPipeline(lang_code="a", repo_id="hexgrad/Kokoro-82M")

    timing = []
    for i, line in enumerate(script["scenes"]):
        parts, words, offset = [], [], 0.0
        for result in pipe(line["say"], voice=voice, speed=speed):
            chunk = np.asarray(result.audio)
            for tok in result.tokens or []:
                if tok.start_ts is not None and tok.text.strip():
                    words.append({"w": tok.text, "t": offset + tok.start_ts})
            parts.append(chunk)
            offset += len(chunk) / RATE
        audio = np.concatenate(parts)
        # Kokoro leaves a little air at both ends; trim it so the gaps are ours.
        loud = np.flatnonzero(np.abs(audio) > 0.01)
        start = max(loud[0] - 600, 0)
        audio = audio[start: loud[-1] + 1200]
        path = OUT / f"{i:02d}.wav"
        sf.write(path, audio, RATE)
        words = [{"w": w["w"], "t": round(max(w["t"] - start / RATE, 0), 3)} for w in words]
        timing.append({"id": line["id"], "seconds": round(len(audio) / RATE, 3), "words": words})
        print(f"{line['id']:>9}  {len(audio) / RATE:5.2f}s  {line['say']}")

    (OUT / "timing.json").write_text(json.dumps({"voice": voice, "lines": timing}, indent=2))
    print(f"total speech {sum(t['seconds'] for t in timing):.2f}s")

if __name__ == "__main__":
    main()
