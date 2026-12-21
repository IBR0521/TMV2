# TruckMates in 45 seconds — script and storyboard

**Who it is for:** the owner or dispatcher of a US carrier with 5–50 trucks.
**What they should feel:** "that's my week, and this makes it easier" — not a feature tour.
**One idea:** the whole job in one place, so you chase less paper and get paid sooner.

Rules it follows (same as the site, design/SITE.md):
- Only true claims. No made-up numbers ("save 10 hours"), no testimonials, no logos, no price.
- The product is the picture: every scene shows a real TruckMates screen, not stock trucks.
- Captions on screen the whole time: most people watch muted.
- Voice: Kokoro (free, runs on the Mac), the owner's choice of 15 December 2026.

Voice-over: about 90 words, roughly 120 words a minute, so it never feels rushed.

| Time | Big words on screen (the benefit) | What the picture shows | Voice-over |
|---|---|---|---|
| 0:00–0:06 | **Your job lives in four places.** | Four things scattered: an email with a rate con, a whiteboard, a pay spreadsheet, a driver's phone photo of a crumpled POD | "Running five trucks or fifty, the job lives everywhere: email, whiteboards, spreadsheets, the driver's phone." |
| 0:06–0:13 | **Book a load in seconds.** | The four things slide into one TruckMates window. A rate con PDF drops in; the New load form fills itself (Dallas TX → Atlanta GA, $2,712, 790 mi) | "TruckMates puts it in one place. Drop in a rate con, and the load fills itself in, ready for you to check." |
| 0:13–0:19 | **See every truck's week.** | Dispatch board. The new load moves from "Needs a driver" onto Luis Ortega's row | "See every truck's week and assign a driver in one click." |
| 0:19–0:26 | **Stop chasing paperwork.** | Driver app on a phone: Arrived → photo of the signed POD → Delivered. A "No signal — saved, will send" moment, then it syncs | "Drivers send photos and signed PODs from their phone, even without signal." |
| 0:26–0:32 | **Invoice the day it delivers.** | Back in the office: the invoice is already drafted with rate con, BOL and POD as one packet; one click sends it to the broker or factor | "So you invoice the day it delivers, and get paid sooner." |
| 0:32–0:38 | **Pay drivers right, every week.** | Luis Ortega's settlement: 6 loads, 4,180 mi, itemized lines, PDF statement | "Every week, pay statements your drivers can check." |
| 0:38–0:45 | **The whole job, in one place.** (the site's own line) | Today screen with ready next steps, then the end card: TruckMates · Built for carriers with 5 to 50 trucks · truckmates-logistic.com | "TruckMates. Less paperwork, faster cash. Built for carriers with five to fifty trucks." |

The figures (Northline Logistics, Dallas → Atlanta, Luis Ortega's week) are the sample data
the site and the design previews already use, so the video and the site tell the same story.

## Defaults taken (owner said "Build it", 21 December 2026)

- 16:9, 1920×1080, 30 frames a second. A 9:16 cut for social can follow from the same scenes.
- No "founding carriers" offer on the end card: it is not on the site.
- Music: a quiet bed generated in code from sine waves (scripts/video/music.py), so there is
  nothing to license or credit.
- Voice: Kokoro `af_heart` (American English, the best-rated Kokoro voice). Other voices can be
  tried by name: `voice.py am_michael`.

## How it is made, and how to make it again

Everything is code, so a change to the words or the app's screens is a re-run, not a re-edit.

| Piece | File |
|---|---|
| The words: headline, caption and what the voice says, per scene | scripts/video/script.json |
| The voice: one WAV per line plus when each word is said | scripts/video/voice.py → out/video/voice/ |
| The music bed | scripts/video/music.py → out/video/music.wav |
| The pictures: seven scenes built from the app's kit and the site's frames, as a function of time | src/ui/video/Explainer.tsx, video.css |
| Filming and mixing | scripts/video/render.mjs → out/video/truckmates-45s.mp4 |

The scenes are placed by the voice: each scene gets the time its line needs, and the moments
inside it (a card appearing, a click) land on the word that names them.

One-time setup (Python 3.12, because Kokoro's text tools do not build on 3.14 yet):

```bash
brew install python@3.12
/opt/homebrew/bin/python3.12 -m venv ~/.cache/truckmates/video-venv
~/.cache/truckmates/video-venv/bin/pip install kokoro soundfile
~/.cache/truckmates/video-venv/bin/pip uninstall -y spacy-curated-transformers curated-transformers curated-tokenizers
```

(The last line removes a spaCy plugin Kokoro does not use and that breaks on current PyTorch.)

Each time, with `pnpm dev` running:

```bash
~/.cache/truckmates/video-venv/bin/python scripts/video/voice.py
~/.cache/truckmates/video-venv/bin/python scripts/video/music.py
node scripts/video/render.mjs
```

`node scripts/video/render.mjs --stills 5,12,30` writes single frames to out/video/stills/ for
checking. To watch it play in a browser: http://127.0.0.1:3000/design-preview/video (dev only).
