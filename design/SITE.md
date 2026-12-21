# The public site — how it is built, and why

The public site (`app/(site)`: home, terms, privacy) has its own
small design language in `src/ui/site`. The app's kit (CLAUDE.md rule 7) still
governs every screen inside the product, and the site *shows* those screens
rather than imitating them.

## What the market does (measured 14 December 2026)

Four TMS and fleet sites were opened in a browser and measured from the live
page, not recalled: Truckbase, Alvys, Rose Rocket, Motive.

| | Truckbase | Alvys | Rose Rocket | Motive |
|---|---|---|---|---|
| Page | white | white | off-white, one dark band | dark hero, then white |
| Headline | Inter 44px / 700 | Inter2 ~48px / 600 | Instrument Serif 80px / 400 | Maison Neue 48px / 500 |
| Main button | solid coral, 4px radius | solid orange, 4px radius | dark green, 8px radius | blue, rounded |
| Main picture | their own app screens | their own app screens | landscape photo, then app cards | their hardware and app |
| Page length | ~13,200px | ~8,700px | ~9,700px | ~10,500px |

What all four have in common, and what this site therefore does:

1. **The product is the picture.** Every feature section shows a real screen
   from the app, in a frame. No stock trucks, no abstract art.
2. **A light page with one or two dark bands.** White or off-white carries the
   reading; a dark band gives the page rhythm and makes the app screens stand out.
3. **One neutral grotesque and one accent colour.** Headings 44–68px, tight
   tracking, weight 600–700. The accent appears on the main button and little else.
4. **Square-ish buttons** (4–8px radius), solid fill, one main action.
5. **A fixed order:** hero with the product → short proof → the problem →
   how it works, one feature per row, alternating sides → everything else in
   a grid → price → questions → one closing call to action.

What this site does *not* copy: customer logos, star ratings and testimonials.
TruckMates has none yet, and a carrier who finds one invented claim stops
believing the rest of the page. The proof strip says things that are simply
true (the price, the trial, unlimited users, data export).

## The rules

- **Colour.** Page `--paper` (warm off-white), text `--ink`, dark bands
  `--night` (the app's own background, so its screens sit flush), one accent:
  `--blue`, the app's primary. A visitor who signs up sees the same blue on the
  first button they press. The app's amber appears only inside app screens,
  where it means "late".
- **Type.** Archivo at normal width for everything; IBM Plex Mono only for
  small labels and figures. Geist is kept out of the site on the owner's
  instruction.
- **Pictures.** `Screen` frames a real approved preview from
  `src/ui/previews` at 1280px wide and scales it down to fit; `Phone` frames
  the driver app. Both are `inert` and labelled, because they are pictures.
  When a preview changes, the site changes with it.
- **No scroll animation.** The previous version hid content until a script
  revealed it, and the script failed: everything under the hero was blank.
  Content is always visible. Only hover states move.
- **The explainer video is one click away, not in the hero.** Truckbase keeps its
  product video on a "Take a tour" page and Alvys links out to its videos; none
  of the four plays one in the hero. So the hero's second button is "Watch it in
  45 seconds", which opens the film (public/video, made by
  scripts/video/render.mjs) over the page with sound, controls and captions,
  and loads nothing until it is pressed. "How it works" stays in the nav.
- **No price on the site** (owner, 15 December 2026) until carriers have used it. When it returns, every price is computed from `src/domain/pricing`, never typed.
