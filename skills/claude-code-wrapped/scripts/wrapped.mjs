#!/usr/bin/env node
// One command for the whole recap: check the machine, collect stats, render the MP4 into Downloads, print the caption.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.dirname(HERE);
const HYPERFRAMES = "hyperframes@0.10.2";
const WORK = path.join(os.homedir(), ".cache", "claude-code-wrapped");
const args = process.argv.slice(2);
const yearArg = args.includes("--year") ? args[args.indexOf("--year") + 1] : String(new Date().getFullYear());
const ENV = { ...process.env, HYPERFRAMES_NO_TELEMETRY: "1", DO_NOT_TRACK: "1", HYPERFRAMES_SKIP_SKILLS: "1" };

const say = (s = "") => process.stdout.write(s + "\n");
const fail = (s) => { process.stderr.write(`\n${s}\n`); process.exit(1); };
const run = (cmd, argv, opts = {}) => spawnSync(cmd, argv, { encoding: "utf8", env: ENV, ...opts });
// Windows can only start npx (a .cmd file) through a shell, and the shell needs each argument quoted.
const runNpx = (argv, opts) => process.platform === "win32"
  ? run("npx", argv.map((a) => `"${a}"`), { ...opts, shell: true })
  : run("npx", argv, opts);

function checkMachine() {
  const major = Number(process.versions.node.split(".")[0]);
  const problems = [];
  if (major < 22) problems.push(`Node ${process.versions.node} is too old. Install Node 22 or later (https://nodejs.org).`);
  const ff = run("ffmpeg", ["-version"]);
  if (ff.status !== 0) {
    problems.push(process.platform === "darwin" ? "FFmpeg is missing. Install it with: brew install ffmpeg"
      : process.platform === "win32" ? "FFmpeg is missing. Install it with: winget install ffmpeg"
      : "FFmpeg is missing. Install it with: sudo apt install ffmpeg");
  }
  if (problems.length) fail("Can't make your video yet:\n- " + problems.join("\n- "));
}

function collect() {
  const out = path.join(WORK, "stats.json");
  say("Reading your Claude Code sessions (they stay on this machine)...");
  const r = run(process.execPath, [path.join(HERE, "collect.mjs"), "--year", yearArg, "--out", out], { stdio: ["ignore", "pipe", "inherit"] });
  if (r.status !== 0) fail("Couldn't read your sessions. See the message above.");
  return JSON.parse(fs.readFileSync(out, "utf8"));
}

const n = (v) => Math.round(v).toLocaleString("en-US");
const compact = (v) => {
  const f = (x, u) => (x >= 100 ? Math.round(x) : Math.round(x * 10) / 10) + u;
  if (v >= 1e12) return f(v / 1e12, "T");
  if (v >= 1e9) return f(v / 1e9, "B");
  if (v >= 1e6) return f(v / 1e6, "M");
  if (v >= 1e5) return f(v / 1e3, "K");
  return n(v);
};

function summary(s) {
  const fav = s.models.share[0];
  say("");
  say(`Your ${s.year} in Claude Code (from ${s.since}):`);
  say(`  Days active        ${n(s.daysActive)}`);
  say(`  Tokens             ${compact(s.tokens.total)} (Claude wrote ${compact(s.tokens.output)})`);
  say(`  Sessions           ${n(s.sessions.count)}, ${n(s.sessions.hours)} hours, longest ${s.sessions.longestHours} h`);
  say(`  Claudes at once    ${n(s.multitasking.maxConcurrent)}`);
  say(`  Favourite model    ${fav ? `${fav.name} (${fav.pct}%)` : "-"}`);
  say(`  Subagents          ${n(s.team.subagents)}`);
  say(`  Peak hour          ${String(s.rhythm.peakHour).padStart(2, "0")}:00 on ${s.rhythm.peakWeekday}s`);
  say(`  Longest streak     ${n(s.streak.days)} days`);
  say(`  Builder type       ${s.builderType}`);
  say(`  API price (est.)   $${n(s.price.usd)}`);
  say("");
}

function outputPath(year) {
  const dl = path.join(os.homedir(), "Downloads");
  const dir = fs.existsSync(dl) ? dl : os.homedir();
  let p = path.join(dir, `claude-code-wrapped-${year}.mp4`);
  for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `claude-code-wrapped-${year}-${i}.mp4`);
  return p;
}

function render(stats) {
  const build = path.join(WORK, "build");
  fs.rmSync(build, { recursive: true, force: true });
  fs.cpSync(path.join(SKILL, "video"), build, { recursive: true });
  fs.mkdirSync(path.join(build, "data"), { recursive: true });
  fs.writeFileSync(path.join(build, "data", "stats.js"), `window.WRAPPED = ${JSON.stringify(stats)};\n`);
  const out = outputPath(stats.year);
  const log = path.join(WORK, "render.log");
  say("Rendering your video. This takes about a minute and needs no GPU...");
  const r = runNpx(["--yes", HYPERFRAMES, "render", "--output", out, "--fps", "30", "--quality", "high", "--video-bitrate", "6M"],
    { cwd: build, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
  fs.writeFileSync(log, (r.stdout || "") + (r.stderr || ""));
  if (r.status !== 0 || !fs.existsSync(out)) {
    const tail = fs.readFileSync(log, "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("@hf-progress")).slice(-25).join("\n");
    fail(`The render failed. Last lines of ${log}:\n${tail || (r.error ? r.error.message : "")}`);
  }
  return out;
}

function caption(s) {
  const fav = s.models.share[0];
  const cfg = fs.readFileSync(path.join(SKILL, "video", "config.js"), "utf8");
  const repo = (cfg.match(/repoUrl:\s*"([^"]+)"/) || [])[1] || "";
  const tag = (cfg.match(/hashtag:\s*"([^"]+)"/) || [])[1] || "";
  const bits = [`${compact(s.tokens.total)} tokens`];
  if (s.multitasking.maxConcurrent > 1) bits.push(`${n(s.multitasking.maxConcurrent)} Claudes at once`);
  if (s.team.subagents) bits.push(`${n(s.team.subagents)} subagents`);
  else if (fav) bits.push(`mostly ${fav.name}`);
  const list = bits.length > 1 ? bits.slice(0, -1).join(", ") + " and " + bits[bits.length - 1] : bits[0];
  return `My ${s.year} in Claude Code: ${list}. I'm ${s.builderType}.\n\nMake yours: ${repo} ${tag}`;
}

checkMachine();
const stats = collect();
summary(stats);
const file = render(stats);
say("");
say(`That's a wrap on ${stats.year}. Thanks for building with Claude this year.`);
say("");
say(`Your video: ${file}`);
say("");
say("Post it on X with this caption:");
say("");
say(caption(stats));
