#!/usr/bin/env node
/**
 * Midnight Horror Studios — "Nightfall Ward 7" local proof clip (~2 minutes).
 *
 * Keyless, offline, no providers, no network, no publishing. Visuals are
 * generated locally with ffmpeg lavfi sources (animated gradients, noise,
 * vignette, drawbox silhouettes, drawtext) — original procedural frames, no
 * bundled third-party assets. Only a system font is referenced at render time.
 *
 * HONESTY: this proof has NO voice narration. No local TTS engine was
 * available on the render host (checked: espeak, espeak-ng, flite, festival,
 * pico2wave, spd-say, piper, edge-tts), so the narration script is delivered
 * as burned-in Hinglish captions plus a mov_text subtitle track over a
 * generated ambient bed. It must never be presented as a narrated episode.
 *
 * Usage:
 *   node scripts/proof_clip_nightfall.mjs [--out=/path/clip.mp4]
 *   node scripts/proof_clip_nightfall.mjs --plan   (print plan JSON, no render)
 *
 * Default output: ../../proof/nightfall-ward-7-proof.mp4 relative to this
 * script (i.e. ~/workspace/stph/proof/ for the standard local clone), plus a
 * sibling .report.json with real ffprobe facts and SHA-256 of the bytes.
 * Requires: ffmpeg, ffprobe on PATH.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BRAND = "Midnight Horror Studios";
export const TITLE = "Nightfall Ward 7";
export const WIDTH = 1280;
export const HEIGHT = 720;
export const FPS = 25;
export const SCENE_SECONDS = 10;

/** 12 scenes x 10 s = 120 s. Caption = narration line for that scene. */
export const SCENES = Object.freeze([
  { heading: "MIDNIGHT HORROR STUDIOS", motif: "WARD 7  -  2:47 AM", c0: "0x0a0f1e", c1: "0x1d1030",
    caption: "Raat ke 2:47 baje, purane hospital ki Ward 7 mein\nsirf ek light jal rahi thi... aur woh bhi kaanp rahi thi." },
  { heading: "NIGHT DUTY", motif: "REGISTER  -  BED 7 : KHAALI", c0: "0x08131a", c1: "0x10241c",
    caption: "Nurse Meera ne register khola. Bed number 7 khaali tha.\nPhir bhi ward ke andar se ghanti bajne ki awaaz aayi." },
  { heading: "GHANTI", motif: "BED 7  -  CALL BELL", c0: "0x140b18", c1: "0x2a0f14",
    caption: "Ek baar... do baar... teesri baar ghanti itni tez baji\nki corridor ki saari lights ek saath blink karne lagi." },
  { heading: "LIFT", motif: "FLOOR 3  -  BINA BULAAYE", c0: "0x0b1020", c1: "0x1a1a2e",
    caption: "Meera corridor mein aayi toh lift khud khul gayi.\nAndar koi nahi tha... bas geele pairon ke nishaan the." },
  { heading: "PURANI FILE", motif: "WARD 7  -  1998 SE BAND", c0: "0x161006", c1: "0x241a08",
    caption: "Store room ki file mein likha tha: Ward 7 saal 1998 se band hai.\nUs raat ke baad, wahan koi patient rakha hi nahi gaya." },
  { heading: "AAWAAZ", motif: "ANDAR SE  -  EK BACHCHA", c0: "0x0a1410", c1: "0x14261a",
    caption: "Tabhi band darwaze ke peeche se ek bachche ki awaaz aayi:\n'Didi... dawai ka time ho gaya hai.'" },
  { heading: "CCTV", motif: "CAMERA 4  -  LIVE", c0: "0x0d0d14", c1: "0x1c2430",
    caption: "CCTV screen par Ward 7 saaf dikh raha tha.\nBed 7 par koi leta tha... aur woh camera ki taraf dekh raha tha." },
  { heading: "BED NUMBER 7", motif: "CHADAR KE NEECHE  -  SAANS", c0: "0x180a10", c1: "0x2e0f1a",
    caption: "Meera ne darwaza khola. Chadar ke neeche kuch saans le raha tha.\nHar saans ke saath monitor par ek nayi line ban rahi thi." },
  { heading: "REGISTER", motif: "PATIENT LIST  -  NAYA NAAM", c0: "0x10081c", c1: "0x20102e",
    caption: "Woh bhaag kar register tak aayi... aur uska khoon jam gaya.\nPatient list mein sabse upar usi ka naam likha tha: Meera, Bed 7." },
  { heading: "3:33 AM", motif: "DARWAAZA  -  BAND", c0: "0x1a0505", c1: "0x300a0a",
    caption: "Ghadi mein 3:33 baje. Ward ka darwaza apne aap band ho gaya,\naur saari ghantiyan ek saath bajne lagi." },
  { heading: "SEEDHIYAAN", motif: "NEECHE... YA WAPAS?", c0: "0x081018", c1: "0x12202c",
    caption: "Meera seedhiyon se neeche bhaagi, bina ruke, bina peeche dekhe.\nLekin har floor par wahi board tha: WARD 7." },
  { heading: "NIGHTFALL WARD 7", motif: "MIDNIGHT HORROR STUDIOS", c0: "0x05070f", c1: "0x160b24",
    caption: "Subah staff ne kaha, Ward 7 toh 25 saal se band hai.\nAgar raat ko wahan se ghanti baje... toh jawab mat dena." },
].map((s) => Object.freeze(s)));

export const PROOF_PLAN = Object.freeze({
  brand: BRAND,
  title: TITLE,
  width: WIDTH,
  height: HEIGHT,
  fps: FPS,
  sceneSeconds: SCENE_SECONDS,
  sceneCount: SCENES.length,
  totalSeconds: SCENES.length * SCENE_SECONDS,
  videoCodec: "libx264 (H.264)",
  audioCodec: "aac",
  voiceNarration: false,
  narrationSubstitute: "burned-in Hinglish captions + mov_text subtitle track over generated ambient bed",
  visuals: "ffmpeg lavfi gradients/noise/vignette/drawbox/drawtext (procedural, original)",
});

const FONT_CANDIDATES = [
  "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
  "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
];
const FONT_REGULAR_CANDIDATES = [
  "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
  "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
];
const TTS_BINARIES = ["espeak-ng", "espeak", "flite", "festival", "pico2wave", "spd-say", "piper", "edge-tts"];

function which(bin) {
  try {
    return execFileSync("which", [bin], { encoding: "utf8" }).trim() || null;
  } catch {
    return null;
  }
}

function run(bin, args) {
  execFileSync(bin, args, { stdio: ["ignore", "ignore", "inherit"] });
}

function srtTime(seconds) {
  const h = String(Math.floor(seconds / 3600)).padStart(2, "0");
  const m = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
  const s = String(Math.floor(seconds % 60)).padStart(2, "0");
  return `${h}:${m}:${s},000`;
}

function escapeFilterPath(p) {
  return p.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--plan")) {
    console.log(JSON.stringify({ ...PROOF_PLAN, scenes: SCENES }, null, 2));
    return;
  }
  for (const bin of ["ffmpeg", "ffprobe"]) {
    if (!which(bin)) throw new Error(`${bin} not found on PATH; cannot render proof clip`);
  }
  const fontBold = FONT_CANDIDATES.find((f) => existsSync(f));
  const fontRegular = FONT_REGULAR_CANDIDATES.find((f) => existsSync(f));
  if (!fontBold || !fontRegular) throw new Error("no usable system sans font found for drawtext");

  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const outArg = args.find((a) => a.startsWith("--out="));
  const outputPath = outArg
    ? path.resolve(outArg.slice("--out=".length))
    : path.resolve(scriptDir, "..", "..", "proof", "nightfall-ward-7-proof.mp4");
  const outDir = path.dirname(outputPath);
  const workDir = path.join(outDir, ".nightfall-work");
  mkdirSync(workDir, { recursive: true });

  const ttsChecked = Object.fromEntries(TTS_BINARIES.map((b) => [b, which(b) ? "present" : "absent"]));

  // --- Scene segments -------------------------------------------------------
  const segmentPaths = [];
  SCENES.forEach((scene, i) => {
    const headingFile = path.join(workDir, `heading-${i}.txt`);
    const motifFile = path.join(workDir, `motif-${i}.txt`);
    const captionFile = path.join(workDir, `caption-${i}.txt`);
    const brandFile = path.join(workDir, `brand-${i}.txt`);
    writeFileSync(headingFile, scene.heading);
    writeFileSync(motifFile, scene.motif);
    writeFileSync(captionFile, scene.caption);
    writeFileSync(brandFile, BRAND);
    const seg = path.join(workDir, `scene-${String(i).padStart(2, "0")}.mp4`);
    // Procedural "ward" silhouette: door + window rectangles whose position
    // drifts per scene, over an animated dark gradient.
    const doorX = 180 + (i % 5) * 170;
    const winX = 880 - (i % 4) * 120;
    const vf = [
      `noise=alls=7:allf=u`,
      `eq=saturation=0.85:brightness=0.07:contrast=1.08`,
      `vignette=PI/5.5`,
      `drawbox=x=${doorX}:y=170:w=190:h=420:color=black@0.55:t=fill`,
      `drawbox=x=${doorX}:y=170:w=190:h=420:color=white@0.18:t=3`,
      `drawbox=x=${winX}:y=150:w=230:h=170:color=0xbfd4e6@0.30:t=fill`,
      `drawbox=x=${winX}:y=150:w=230:h=170:color=white@0.22:t=3`,
      `drawbox=x=0:y=560:w=${WIDTH}:h=160:color=black@0.62:t=fill`,
      `drawtext=fontfile='${escapeFilterPath(fontBold)}':textfile='${escapeFilterPath(headingFile)}':fontsize=54:fontcolor=0xe8e4d8:x=(w-text_w)/2:y=64:shadowcolor=black:shadowx=2:shadowy=2`,
      `drawtext=fontfile='${escapeFilterPath(fontRegular)}':textfile='${escapeFilterPath(motifFile)}':fontsize=26:fontcolor=0x9fb4c8:x=(w-text_w)/2:y=132`,
      `drawtext=fontfile='${escapeFilterPath(fontRegular)}':textfile='${escapeFilterPath(captionFile)}':fontsize=31:fontcolor=white:x=(w-text_w)/2:y=588:line_spacing=10:shadowcolor=black:shadowx=2:shadowy=2`,
      `drawtext=fontfile='${escapeFilterPath(fontRegular)}':textfile='${escapeFilterPath(brandFile)}':fontsize=20:fontcolor=white@0.55:x=w-text_w-28:y=24`,
      `fade=t=in:st=0:d=0.6`,
      `fade=t=out:st=${SCENE_SECONDS - 0.6}:d=0.6`,
      `format=yuv420p`,
    ].join(",");
    run("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-y",
      "-f", "lavfi",
      "-i", `gradients=s=${WIDTH}x${HEIGHT}:c0=${scene.c0}:c1=${scene.c1}:speed=0.012:r=${FPS}:d=${SCENE_SECONDS}`,
      "-vf", vf,
      "-t", String(SCENE_SECONDS),
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-pix_fmt", "yuv420p",
      "-an", seg,
    ]);
    segmentPaths.push(seg);
  });

  // --- Subtitles (SRT -> mov_text) -----------------------------------------
  const srtPath = path.join(workDir, "captions.srt");
  writeFileSync(srtPath, SCENES.map((scene, i) =>
    `${i + 1}\n${srtTime(i * SCENE_SECONDS)} --> ${srtTime((i + 1) * SCENE_SECONDS)}\n${scene.caption.replace(/\n/g, " ")}\n`
  ).join("\n"));

  // --- Ambient bed: low drone + heartbeat pulse + filtered noise ------------
  const total = PROOF_PLAN.totalSeconds;
  const ambientPath = path.join(workDir, "ambient.wav");
  run("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", `sine=frequency=55:sample_rate=48000:duration=${total}`,
    "-f", "lavfi", "-i", `sine=frequency=82.41:sample_rate=48000:duration=${total}`,
    "-f", "lavfi", "-i", `sine=frequency=48:sample_rate=48000:duration=${total}`,
    "-f", "lavfi", "-i", `anoisesrc=color=pink:sample_rate=48000:duration=${total}:amplitude=0.5`,
    "-filter_complex",
    "[0:a]volume=0.42[a0];" +
    "[1:a]volume=0.24,tremolo=f=0.13:d=0.7[a1];" +
    "[2:a]volume=0.55,tremolo=f=1.05:d=0.92[a2];" +
    "[3:a]lowpass=f=420,volume=0.13[a3];" +
    `[a0][a1][a2][a3]amix=inputs=4:normalize=0,alimiter=limit=0.85,` +
    `afade=t=in:st=0:d=2,afade=t=out:st=${total - 3}:d=3,pan=stereo|c0=c0|c1=c0[aout]`,
    "-map", "[aout]", "-ar", "48000", "-ac", "2", ambientPath,
  ]);

  // --- Assemble --------------------------------------------------------------
  const concatList = path.join(workDir, "concat.txt");
  writeFileSync(concatList, segmentPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n") + "\n");
  const silentVideo = path.join(workDir, "video-only.mp4");
  run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y",
    "-f", "concat", "-safe", "0", "-i", concatList, "-c", "copy", silentVideo]);

  run("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-i", silentVideo, "-i", ambientPath, "-i", srtPath,
    "-map", "0:v:0", "-map", "1:a:0", "-map", "2:s:0",
    "-c:v", "copy",
    "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2",
    "-c:s", "mov_text",
    "-metadata", `title=${TITLE} - Proof Clip`,
    "-metadata", `artist=${BRAND}`,
    "-metadata", "comment=Local proof clip. No voice narration: no local TTS available on render host. Burned-in Hinglish captions + subtitle track over generated ambient bed. Procedural visuals.",
    "-metadata:s:s:0", "language=hin",
    "-metadata:s:s:0", "title=Hinglish captions",
    "-t", String(total),
    "-movflags", "+faststart",
    outputPath,
  ]);

  // --- Verify with real ffprobe + hash ---------------------------------------
  const probe = JSON.parse(execFileSync("ffprobe", [
    "-v", "error", "-show_entries",
    "stream=codec_type,codec_name,width,height,avg_frame_rate,sample_rate,channels,duration",
    "-show_entries", "format=duration,size,format_name",
    "-of", "json", outputPath,
  ], { encoding: "utf8" }));
  const sha256 = createHash("sha256").update(readFileSync(outputPath)).digest("hex");
  const report = {
    clip: outputPath,
    brand: BRAND,
    title: TITLE,
    voiceNarration: false,
    ttsBlocker: "no local TTS engine available on render host",
    ttsChecked,
    narrationSubstitute: PROOF_PLAN.narrationSubstitute,
    visuals: PROOF_PLAN.visuals,
    fonts: { bold: fontBold, regular: fontRegular },
    plannedSeconds: total,
    sceneCount: SCENES.length,
    sha256,
    sizeBytes: statSync(outputPath).size,
    ffprobe: probe,
  };
  const reportPath = outputPath.replace(/\.mp4$/i, "") + ".report.json";
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
  rmSync(workDir, { recursive: true, force: true });
  console.log(JSON.stringify({ code: "PROOF_CLIP_COMPLETE", clip: outputPath, report: reportPath, sha256, sizeBytes: report.sizeBytes, duration: probe.format?.duration }, null, 2));
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  try {
    main();
  } catch (error) {
    console.error(JSON.stringify({ code: "PROOF_CLIP_FAILED", message: error.message }));
    process.exit(1);
  }
}
