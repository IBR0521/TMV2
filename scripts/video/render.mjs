/**
 * Films the explainer (src/ui/video/Explainer.tsx) and lays the voice under it.
 *
 *   pnpm dev                                   # in another terminal
 *   node scripts/video/render.mjs              # the whole film -> out/video/truckmates-45s.mp4
 *   node scripts/video/render.mjs --stills 3,9,15   # single frames -> out/video/stills/
 *   node scripts/video/render.mjs --mix        # keep the filmed picture, redo only the sound
 *
 * The page draws any moment it is told to (window.__seek), so this steps
 * through it 30 times a second, photographs each frame and hands them to
 * ffmpeg. Then each recorded line (scripts/video/voice.py) is placed at the
 * time the page's plan gives it, over a quiet music bed if out/video/music.wav
 * exists.
 *
 * Real footage (scripts/video/footage.json) goes underneath: the page is
 * photographed with a clear background, the clips are laid on a blue field in
 * out/video/background.mp4, cut on the words of each scene's line, and the
 * page is laid over them.
 */
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const OUT = join(ROOT, "out", "video");
const VOICE = join(OUT, "voice");
const FPS = 30;
const BASE = process.env.VIDEO_BASE ?? "http://127.0.0.1:3000";

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1] ?? "";
};

function run(cmd, args, input) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: [input ? "pipe" : "ignore", "inherit", "inherit"] });
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}`))));
    if (input) input(p.stdin);
  });
}

const norm = (w) => w.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Fetches any clip not yet on disk (into its own folder; ffmpeg only ever reads them as video). */
async function fetchClips(footage) {
  const dir = join(OUT, "footage", "raw");
  mkdirSync(dir, { recursive: true });
  for (const [id, clip] of Object.entries(footage.clips)) {
    const file = join(dir, `${id}.mp4`);
    if (existsSync(file)) continue;
    console.log(`Downloading clip ${id} from Pexels…`);
    await run("curl", ["-sSL", "-o", file, clip.url]);
  }
  return dir;
}

/** Blue everywhere, with each scene's clips cut in on the words of its line. */
async function buildBackground(plan, footage, total) {
  const dir = await fetchClips(footage);
  const inputs = [];
  const chains = [`color=c=0x1767d2:s=1920x1080:r=${FPS}:d=${total}[bg0]`];
  let last = "bg0";
  let n = 0;
  for (const p of plan) {
    const cuts = footage.scenes[p.id] ?? [];
    const at = cuts.map((c) => {
      if (!c.word) return p.start;
      const hit = p.words.find((w) => norm(w.w).startsWith(norm(c.word)));
      return p.voice + (hit ? hit.t : 0) - 0.15;
    });
    cuts.forEach((c, i) => {
      const a = at[i];
      // The last cut runs past the scene's end, under the next scene's fade-in.
      const b = i + 1 < cuts.length ? at[i + 1] : p.end + 0.6;
      inputs.push("-i", join(dir, `${c.clip}.mp4`));
      const k = inputs.length / 2 - 1;
      chains.push(
        `[${k}:v]trim=start=${c.from}:duration=${(b - a).toFixed(3)},setpts=PTS-STARTPTS+${a.toFixed(3)}/TB,fps=${FPS},scale=1920:1080,setsar=1[c${n}]`,
        `[${last}][c${n}]overlay=enable='between(t,${a.toFixed(3)},${b.toFixed(3)})':eof_action=pass[bg${n + 1}]`,
      );
      last = `bg${n + 1}`;
      n++;
    });
  }
  const file = join(OUT, "background.mp4");
  await run("ffmpeg", [
    "-y", "-loglevel", "error", ...inputs, "-filter_complex", chains.join(";"), "-map", `[${last}]`,
    "-t", String(total), "-c:v", "libx264", "-preset", "fast", "-crf", "14", "-pix_fmt", "yuv420p", file,
  ]);
  return file;
}

const stamp = (t) => {
  const ms = Math.round(t * 1000);
  const h = (n, w = 2) => String(n).padStart(w, "0");
  return `${h(Math.floor(ms / 3_600_000))}:${h(Math.floor(ms / 60_000) % 60)}:${h(Math.floor(ms / 1000) % 60)}.${h(ms % 1000, 3)}`;
};

/**
 * The copy the website plays (public/video): the film at a web size, a still
 * to show before it plays, and captions of what the voice says, so it works
 * with the sound off.
 */
async function publishForSite(plan, film) {
  const site = join(ROOT, "public", "video");
  mkdirSync(site, { recursive: true });
  await run("ffmpeg", [
    "-y", "-loglevel", "error", "-i", film, "-c:v", "libx264", "-preset", "slow", "-crf", "24", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", join(site, "truckmates-45s.mp4"),
  ]);
  // The poster: the book scene, the load filled in from the rate con and booked.
  const book = plan.find((p) => p.id === "book") ?? plan[0];
  await run("ffmpeg", [
    "-y", "-loglevel", "error", "-ss", String(book.end - 0.4), "-i", film, "-frames:v", "1", "-vf", "scale=1280:-2",
    "-q:v", "3", join(site, "truckmates-45s.jpg"),
  ]);
  const words = JSON.parse(readFileSync(join(ROOT, "scripts", "video", "script.json"), "utf8")).scenes;
  const cues = plan.map((p) => {
    const text = words.find((w) => w.id === p.id)?.text ?? "";
    return `${stamp(p.voice)} --> ${stamp(Math.min(p.end, p.voice + p.seconds + 0.6))}\n${text}`;
  });
  writeFileSync(join(site, "truckmates-45s.vtt"), `WEBVTT\n\n${cues.join("\n\n")}\n`);
  console.log(`For the site: ${site}`);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const timingFile = join(VOICE, "timing.json");
  const timing = existsSync(timingFile) ? JSON.parse(readFileSync(timingFile, "utf8")).lines : null;
  if (!timing) console.warn("No out/video/voice/timing.json yet: using estimated timing and no voice.");

  const url = new URL("/design-preview/video", BASE);
  url.searchParams.set("render", "1");
  if (timing) url.searchParams.set("timing", JSON.stringify(timing));

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await page.goto(url.toString(), { waitUntil: "networkidle", timeout: 180_000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
  // The dev server's own badge is not part of the film, and the page is clear
  // wherever a scene draws nothing, so the footage shows through.
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; } html, body, body > div { background: transparent !important; }" });
  // Let the framed screens measure themselves once before the first frame.
  await page.evaluate(() => window.__seek(0));
  await page.waitForTimeout(500);
  const plan = await page.evaluate(() => window.__plan);
  const total = plan[plan.length - 1].end;
  const film = join(OUT, "truckmates-45s.mp4");
  if (process.argv.includes("--site") && existsSync(film)) {
    await browser.close();
    await publishForSite(plan, film);
    return;
  }
  const footage = JSON.parse(readFileSync(join(ROOT, "scripts", "video", "footage.json"), "utf8"));
  const background = await buildBackground(plan, footage, total);

  const stills = arg("stills");
  if (stills !== undefined) {
    const dir = join(OUT, "stills");
    mkdirSync(dir, { recursive: true });
    for (const s of stills.split(",").map(Number)) {
      await page.evaluate((t) => window.__seek(t), s);
      const ui = join(dir, "ui.png");
      await page.screenshot({ path: ui, omitBackground: true });
      await run("ffmpeg", [
        "-y", "-loglevel", "error", "-ss", String(s), "-i", background, "-i", ui,
        "-filter_complex", "[0:v][1:v]overlay", "-frames:v", "1", join(dir, `t${s.toFixed(2).padStart(5, "0")}.png`),
      ]);
    }
    console.log(plan.map((p) => `${p.id.padEnd(9)} ${p.start.toFixed(2)}–${p.end.toFixed(2)}  voice ${p.voice.toFixed(2)}`).join("\n"));
    await browser.close();
    return;
  }

  const picture = join(OUT, "picture.mp4");
  const frames = Math.round(total * FPS);
  const mixOnly = process.argv.includes("--mix") && existsSync(picture);
  if (!mixOnly) console.log(`Filming ${frames} frames (${total.toFixed(2)}s)…`);
  if (!mixOnly) await run(
    "ffmpeg",
    [
      "-y", "-loglevel", "error", "-i", background, "-f", "image2pipe", "-framerate", String(FPS), "-i", "-",
      "-filter_complex", "[0:v][1:v]overlay=shortest=1,format=yuv420p[v]", "-map", "[v]",
      "-c:v", "libx264", "-preset", "slow", "-crf", "16", picture,
    ],
    async (stdin) => {
      for (let f = 0; f < frames; f++) {
        await page.evaluate((t) => window.__seek(t), f / FPS);
        const png = await page.screenshot({ type: "png", omitBackground: true });
        if (!stdin.write(png)) await new Promise((r) => stdin.once("drain", r));
        if (f % 150 === 0) console.log(`  ${(f / FPS).toFixed(0)}s`);
      }
      stdin.end();
    },
  );
  await browser.close();

  // The sound: every line at its place, then a quiet bed under it all.
  const inputs = ["-i", picture];
  const chains = [];
  const lines = timing ? plan.map((p, i) => ({ p, file: join(VOICE, `${String(i).padStart(2, "0")}.wav`) })).filter((x) => existsSync(x.file)) : [];
  lines.forEach(({ p, file }, i) => {
    inputs.push("-i", file);
    const ms = Math.round(p.voice * 1000);
    chains.push(`[${i + 1}:a]aresample=48000,adelay=${ms}|${ms},apad=whole_dur=${total}[v${i}]`);
  });
  const music = join(OUT, "music.wav");
  const hasMusic = existsSync(music);
  if (hasMusic) {
    inputs.push("-i", music);
    chains.push(`[${lines.length + 1}:a]aresample=48000,atrim=0:${total},volume=0.16,afade=t=in:d=1,afade=t=out:st=${total - 2}:d=2[m]`);
  }
  const voices = lines.map((_, i) => `[v${i}]`).join("");
  const n = lines.length + (hasMusic ? 1 : 0);
  if (n === 0) {
    console.log(`Done (no sound): ${picture}`);
    return;
  }
  chains.push(`${voices}${hasMusic ? "[m]" : ""}amix=inputs=${n}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,aformat=channel_layouts=stereo[a]`);
  await run("ffmpeg", [
    "-y", "-loglevel", "error", ...inputs, "-filter_complex", chains.join(";"), "-map", "0:v", "-map", "[a]",
    "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", String(total), "-movflags", "+faststart", film,
  ]);
  console.log(`Done: ${film}`);
  await publishForSite(plan, film);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
