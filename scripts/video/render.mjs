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
 */
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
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
  // The dev server's own badge is not part of the film.
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  // Let the framed screens measure themselves once before the first frame.
  await page.evaluate(() => window.__seek(0));
  await page.waitForTimeout(500);
  const plan = await page.evaluate(() => window.__plan);
  const total = plan[plan.length - 1].end;

  const stills = arg("stills");
  if (stills !== undefined) {
    const dir = join(OUT, "stills");
    mkdirSync(dir, { recursive: true });
    for (const s of stills.split(",").map(Number)) {
      await page.evaluate((t) => window.__seek(t), s);
      await page.screenshot({ path: join(dir, `t${s.toFixed(2).padStart(5, "0")}.png`) });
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
    ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-i", "-", "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", picture],
    async (stdin) => {
      for (let f = 0; f < frames; f++) {
        await page.evaluate((t) => window.__seek(t), f / FPS);
        const png = await page.screenshot({ type: "png" });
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
  const film = join(OUT, "truckmates-45s.mp4");
  await run("ffmpeg", [
    "-y", "-loglevel", "error", ...inputs, "-filter_complex", chains.join(";"), "-map", "0:v", "-map", "[a]",
    "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", String(total), "-movflags", "+faststart", film,
  ]);
  console.log(`Done: ${film}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
