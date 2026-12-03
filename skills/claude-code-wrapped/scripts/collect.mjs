#!/usr/bin/env node
// Reads Claude Code session files and writes stats.json: numbers, dates and a fixed list of safe labels only.
// No prompt text, file path, project name, custom skill name or MCP server name ever reaches the output.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const YEAR = Number(opt("--year", new Date().getFullYear()));
const OUT = opt("--out", path.join(process.cwd(), "stats.json"));
const ROOT = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "projects");

const IDLE_MS = 15 * 60 * 1000;
const RUNNING_GAP_MS = 5 * 60 * 1000;
// A sitting ends after an hour with no replies. Desktop app sessions stay open for weeks,
// so a whole session is not one sitting.
const SITTING_GAP_MS = 60 * 60 * 1000;
// A month needs this many active days before its favourite model counts as a switch.
const MIN_MONTH_DAYS = 7;
const WAR_AND_PEACE_TOKENS = 780_000;

const BUILTIN_TOOLS = new Set([
  "Bash", "Read", "Edit", "MultiEdit", "Write", "Grep", "Glob", "LS", "WebSearch", "WebFetch", "TodoWrite",
  "NotebookEdit", "NotebookRead", "Agent", "Task", "Skill", "AskUserQuestion", "ToolSearch", "Monitor", "Workflow",
  "ExitPlanMode", "EnterPlanMode", "BashOutput", "KillShell", "KillBash", "SendMessage", "TaskCreate", "TaskUpdate",
  "TaskList", "TaskGet", "TaskStop", "TaskOutput", "ListAgents", "ScheduleWakeup", "CronCreate", "CronList",
  "CronDelete", "EnterWorktree", "ExitWorktree", "LSP", "advisor", "ReportFindings", "SlashCommand",
]);
const BUILTIN_AGENTS = new Set([
  "general-purpose", "Explore", "Plan", "claude-code-guide", "statusline-setup", "output-style-setup", "fork",
  "claude", "web-fetch",
]);
const BUILTIN_SKILLS = new Set([
  "code-review", "simplify", "security-review", "init", "loop", "schedule", "claude-api", "update-config",
  "keybindings-help", "fewer-permission-prompts", "run", "review", "plugin-authoring", "workflow-authoring",
  "claude-approvals", "dataviz", "pr-comments", "statusline", "insights",
  "artifact-design", "artifact-capabilities", "artifact-diagramming",
  // Anthropic's skills from claude.ai, listed by name so that nothing private can slip through.
  ...["docx", "pdf", "pptx", "xlsx", "skill-creator", "docs", "built-in-browser", "chrome-browser", "computer-use",
    "google-workspace", "deep-research", "artifact-emulator", "consolidate-memory", "import-memory",
    "explain-usage", "morning", "setup-claude"].map((n) => "anthropic-skills:" + n),
]);
const SKIP_COMMANDS = new Set([
  "clear", "compact", "model", "config", "help", "exit", "quit", "resume", "status", "cost", "usage", "login",
  "logout", "memory", "mcp", "permissions", "agents", "hooks", "doctor", "fast", "effort", "context", "add-dir",
  "plugin", "plugins", "ide", "terminal-setup", "vim", "theme", "export", "rewind", "release-notes", "bug",
  "feedback", "upgrade", "privacy-settings", "output-style", "statusline", "todos", "bashes", "tasks", "workflows",
  "skills", "rename", "branch", "copy", "sandbox", "stats", "remote-env", "teleport", "btw", "approvals",
  "claude-code-wrapped",
]);

const PRICES = JSON.parse(fs.readFileSync(path.join(HERE, "prices.json"), "utf8"));

function modelKey(id) {
  if (typeof id !== "string") return null;
  const s = id.toLowerCase().replace(/^(us\.|eu\.|apac\.|global\.)?anthropic\./, "").replace(/@.*$/, "");
  let m = s.match(/claude-(fable|mythos|opus|sonnet|haiku)-(\d+)(?:-(\d))?(?:-\d{8})?(?:-v\d.*)?$/);
  if (m) return `${m[1]}-${m[2]}${m[3] ? "-" + m[3] : ""}`;
  m = s.match(/claude-(\d)(?:-(\d))?-(opus|sonnet|haiku)/);
  if (m) return `${m[3]}-${m[1]}${m[2] ? "-" + m[2] : ""}`;
  return null;
}

function displayName(key) {
  if (!key) return "Other";
  const [fam, ...ver] = key.split("-");
  return `${fam[0].toUpperCase()}${fam.slice(1)} ${ver.join(".")}`;
}

function priceFor(key) {
  if (!key) return null;
  if (PRICES.models[key]) return PRICES.models[key];
  const fam = key.split("-")[0];
  return PRICES.models[PRICES.familyFallback[fam]] || null;
}

function costOf(key, u, speed) {
  const p = priceFor(key);
  if (!p) return 0;
  const w = u.cache_creation || {};
  const w1h = w.ephemeral_1h_input_tokens || 0;
  const w5m = w.ephemeral_5m_input_tokens ?? Math.max(0, (u.cache_creation_input_tokens || 0) - w1h);
  let rate = p;
  if (p.longContext && (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) > p.longContext.above) {
    rate = { ...p, ...p.longContext };
  }
  const mult = speed === "fast" ? rate.fastMultiplier || 1 : 1;
  return mult * ((u.input_tokens || 0) * rate.input + (u.output_tokens || 0) * rate.output + w5m * rate.cacheWrite5m +
    w1h * rate.cacheWrite1h + (u.cache_read_input_tokens || 0) * rate.cacheRead) / 1e6;
}

function listFiles(dir) {
  const out = [];
  const walk = (d) => {
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && e.name.endsWith(".jsonl")) out.push(p);
    }
  };
  walk(dir);
  return out;
}

const yearStart = new Date(YEAR, 0, 1).getTime();
const yearEnd = new Date(YEAR + 1, 0, 1).getTime();

const messages = new Map();
const toolUseSeen = new Set();
const sessions = new Map();
const tools = new Map();
const agentTypes = new Map();
const skills = new Map();
let workflows = 0;
let interrupts = 0;
let clears = 0;
let compacts = 0;
let workflowAgents = 0;
const prompts = [];
const seenUuid = new Set();

function bump(map, k, n = 1) { map.set(k, (map.get(k) || 0) + n); }

function sessionOf(file) {
  const rel = path.relative(ROOT, file).split(path.sep);
  const isMain = rel.length === 2;
  const key = rel[0] + "/" + (isMain ? rel[1].replace(/\.jsonl$/, "") : rel[1]);
  if (!sessions.has(key)) sessions.set(key, { agents: 0, mainTimes: [] });
  return { key, isMain, isWorkflowAgent: rel.includes("workflows") };
}

function inYear(ts) { return ts >= yearStart && ts < yearEnd; }

function onAssistant(d, sess) {
  const m = d.message;
  if (!m || typeof m !== "object") return false;
  const ts = Date.parse(d.timestamp);
  if (!inYear(ts)) return false;
  const id = m.id || d.uuid;
  if (id && m.usage && m.model !== "<synthetic>") {
    messages.set(id, { ts, key: modelKey(m.model), raw: !!m.model, u: m.usage, speed: m.usage.speed, sess: sess.key, main: sess.isMain });
  }
  if (!Array.isArray(m.content)) return true;
  for (const b of m.content) {
    if (!b || b.type !== "tool_use" || !b.name) continue;
    if (b.id) {
      if (toolUseSeen.has(b.id)) continue;
      toolUseSeen.add(b.id);
    }
    const name = b.name.startsWith("mcp__") ? "MCP tools" : BUILTIN_TOOLS.has(b.name) ? b.name : "Other tools";
    bump(tools, name === "Task" ? "Agent" : name);
    const inp = b.input || {};
    if (b.name === "Agent" || b.name === "Task") {
      const t = inp.subagent_type || "general-purpose";
      bump(agentTypes, BUILTIN_AGENTS.has(t) ? t : "custom");
      sessions.get(sess.key).agents++;
    } else if (b.name === "Workflow") {
      workflows++;
    } else if (b.name === "Skill" && typeof inp.skill === "string") {
      countSkill(inp.skill);
    }
  }
  return true;
}

function countSkill(name) {
  const n = name.replace(/^\//, "").trim();
  if (!n || SKIP_COMMANDS.has(n)) return;
  // Counted per skill, so different custom skills are not added up as one.
  // The name stays inside this script: only a built-in name or "custom" is written out.
  bump(skills, n);
}

function textOf(c) {
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map((b) => (b && typeof b.text === "string" ? b.text : b && typeof b.content === "string" ? b.content : "")).join("\n");
  return "";
}

// Where a session runs decides how the messages you type are tagged:
// - In the terminal (entrypoint "cli"), they are "typed", "queued" or "suggestion_accepted".
// - In the Claude desktop app and other apps built on the Agent SDK, they are "sdk",
//   and messages the app adds by itself are "system".
// - Headless runs (claude -p and SDK scripts, entrypoint "sdk-*") have no person typing.
const TERMINAL_SOURCES = new Set(["typed", "queued", "suggestion_accepted"]);

function isHumanPrompt(d, t) {
  if (d.isMeta || d.isSidechain) return false;
  const headless = typeof d.entrypoint === "string" && d.entrypoint.startsWith("sdk");
  if (d.promptSource) return TERMINAL_SOURCES.has(d.promptSource) || (d.promptSource === "sdk" && !headless);
  if (headless) return false;
  const s = t.trimStart();
  return s.length > 0 && !/^(<|\[Request interrupted|This session is being continued|Caveat:)/.test(s);
}

function onUser(d, sess) {
  const ts = Date.parse(d.timestamp);
  if (!inYear(ts) || (d.uuid && seenUuid.has(d.uuid))) return;
  if (d.uuid) seenUuid.add(d.uuid);
  const content = d.message && d.message.content;
  const isToolResult = Array.isArray(content) && content.some((b) => b && b.type === "tool_result");
  const t = textOf(content);
  const blocks = typeof content === "string" ? [content] : Array.isArray(content) ? content.filter((b) => b && b.type === "text").map((b) => b.text || "") : [];
  if (blocks.some((x) => x.trimStart().startsWith("[Request interrupted by user"))) interrupts++;
  if (isToolResult) return;
  if (sess.isMain && isHumanPrompt(d, t)) prompts.push(ts);
  const cmd = t.match(/<command-name>\/?([\w:.-]+)<\/command-name>/);
  if (cmd) {
    if (cmd[1] === "clear") clears++;
    else if (cmd[1] !== "compact") countSkill(cmd[1]);
  }
}

async function readFile(file) {
  const sess = sessionOf(file);
  let active = false;
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: "utf8" }), crlfDelay: Infinity });
  for await (const line of rl) {
    if (line.startsWith('{"type":"') && !line.startsWith('{"type":"assistant"') && !line.startsWith('{"type":"user"') &&
        !line.startsWith('{"type":"system"')) continue;
    let kind = null;
    if (line.includes('"type":"assistant"')) kind = "a";
    else if (line.includes('"type":"user"') && (!line.includes('"tool_result"') || line.includes("[Request interrupted by user"))) kind = "u";
    else if (line.includes('"compact_boundary"')) kind = "c";
    if (!kind) continue;
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    if (kind === "a" && d.type === "assistant") active = onAssistant(d, sess) || active;
    else if (kind === "u" && d.type === "user") onUser(d, sess);
    else if (kind === "c" && d.type === "system" && d.subtype === "compact_boundary" && inYear(Date.parse(d.timestamp))) {
      if (!d.uuid || !seenUuid.has(d.uuid)) { compacts++; if (d.uuid) seenUuid.add(d.uuid); }
    }
  }
  if (active && !sess.isMain && sess.isWorkflowAgent) { workflowAgents++; sessions.get(sess.key).agents++; }
}

const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const monthKey = (t) => dayKey(t).slice(0, 7);
const activeMs = (times) => { let s = 0; for (let i = 1; i < times.length; i++) { const g = times[i] - times[i - 1]; if (g <= IDLE_MS) s += g; } return s; };
const longestSittingMs = (times) => {
  let best = 0, cur = 0;
  for (let i = 1; i < times.length; i++) {
    const g = times[i] - times[i - 1];
    if (g > SITTING_GAP_MS) cur = 0;
    else if (g <= IDLE_MS) { cur += g; best = Math.max(best, cur); }
  }
  return best;
};
const top = (map) => [...map.entries()].sort((a, b) => b[1] - a[1]);

async function main() {
  if (!fs.existsSync(ROOT)) throw new Error(`No Claude Code sessions found at ${ROOT}`);
  const files = listFiles(ROOT);
  const totalBytes = files.reduce((s, f) => s + fs.statSync(f).size, 0);
  let done = 0, doneBytes = 0, lastPct = 0;
  const started = Date.now();
  const queue = [...files];
  const worker = async () => {
    while (queue.length) {
      const f = queue.shift();
      const size = fs.statSync(f).size;
      await readFile(f);
      done++; doneBytes += size;
      const pct = Math.floor((doneBytes / Math.max(1, totalBytes)) * 100);
      if (pct >= lastPct + 10) { lastPct = pct - (pct % 10); process.stderr.write(`  read ${lastPct}% (${done}/${files.length} files)\n`); }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));

  const tok = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };
  const byModel = new Map(), monthModel = new Map(), monthTokens = new Map();
  const allTimes = [], hour = Array(24).fill(0), weekday = Array(7).fill(0), days = new Set();
  let cost = 0, unpriced = 0;
  const now = Date.now(), last30 = Math.min(now, yearEnd) - 30 * 864e5;
  let tokensLast30 = 0;
  for (const m of messages.values()) {
    const u = m.u;
    const t = (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
    tok.input += u.input_tokens || 0; tok.output += u.output_tokens || 0;
    tok.cacheWrite += u.cache_creation_input_tokens || 0; tok.cacheRead += u.cache_read_input_tokens || 0;
    if (m.ts >= last30) tokensLast30 += t;
    bump(monthTokens, monthKey(m.ts), t);
    const c = costOf(m.key, u, m.speed);
    if (!c && t && !priceFor(m.key)) unpriced += t;
    cost += c;
    const name = displayName(m.key);
    bump(byModel, name, u.output_tokens || 0);
    const mk = monthKey(m.ts);
    if (!monthModel.has(mk)) monthModel.set(mk, new Map());
    bump(monthModel.get(mk), name, u.output_tokens || 0);
    allTimes.push(m.ts);
    if (m.main) sessions.get(m.sess).mainTimes.push(m.ts);
  }
  if (!messages.size) throw new Error(`No Claude Code activity found for ${YEAR}`);
  const rhythmTimes = prompts.length ? prompts : [...messages.values()].filter((m) => m.main).map((m) => m.ts);
  for (const ts of rhythmTimes) {
    const d = new Date(ts);
    hour[d.getHours()]++; weekday[d.getDay()]++; days.add(dayKey(ts));
  }
  allTimes.sort((a, b) => a - b);

  let sessionCount = 0, longest = 0, maxAgents = 0;
  for (const s of sessions.values()) {
    if (s.mainTimes.length) { sessionCount++; s.mainTimes.sort((a, b) => a - b); longest = Math.max(longest, longestSittingMs(s.mainTimes)); }
    maxAgents = Math.max(maxAgents, s.agents);
  }
  // A session counts as running from one reply to the next while they are at most RUNNING_GAP_MS apart.
  const edges = [];
  for (const s of sessions.values()) {
    const t = s.mainTimes;
    let from = t[0];
    for (let i = 0; i < t.length; i++) {
      if (i === t.length - 1 || t[i + 1] - t[i] > RUNNING_GAP_MS) { edges.push([from, 1], [t[i] + 1, -1]); from = t[i + 1]; }
    }
  }
  edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let maxConc = 0, maxConcAt = null, running = 0;
  for (const [t, d] of edges) { running += d; if (running > maxConc) { maxConc = running; maxConcAt = t; } }

  const sortedDays = [...days].sort();
  let streak = 0, run = 0, prev = null, streakEnd = null;
  for (const d of sortedDays) {
    const t = new Date(d + "T12:00:00").getTime();
    run = prev !== null && Math.round((t - prev) / 864e5) === 1 ? run + 1 : 1;
    if (run > streak) { streak = run; streakEnd = d; }
    prev = t;
  }

  let lateMin = -1;
  for (const t of rhythmTimes) {
    const d = new Date(t);
    const h = d.getHours();
    const mins = ((h + 24 - 18) % 24) * 60 + d.getMinutes();
    if ((h < 5 || h >= 18) && mins > lateMin) lateMin = mins;
  }
  const latest = lateMin >= 0 ? `${String((Math.floor(lateMin / 60) + 18) % 24).padStart(2, "0")}:${String(lateMin % 60).padStart(2, "0")}` : null;

  const modelShare = top(byModel).filter(([n]) => n !== "Other" || byModel.size === 1).slice(0, 4);
  const outSum = [...byModel.values()].reduce((a, b) => a + b, 0) || 1;
  const daysPerMonth = new Map();
  for (const d of days) bump(daysPerMonth, d.slice(0, 7));
  const timeline = [...monthModel.keys()].sort()
    .filter((mk) => (daysPerMonth.get(mk) || 0) >= MIN_MONTH_DAYS)
    .map((mk) => ({ month: mk, model: top(monthModel.get(mk))[0][0] }));
  const switches = timeline.filter((x, i) => i === 0 || x.model !== timeline[i - 1].model);

  const subagents = (tools.get("Agent") || 0) + workflowAgents;
  const topAgent = top(agentTypes)[0] || null;
  const topSkillRaw = top(skills)[0] || null;
  const topSkill = topSkillRaw && [BUILTIN_SKILLS.has(topSkillRaw[0]) ? topSkillRaw[0].replace(/^anthropic-skills:/, "") : "custom", topSkillRaw[1]];
  const toolRank = top(tools).filter(([n]) => n !== "Other tools").slice(0, 3);
  const hoursTotal = activeMs(allTimes) / 36e5;
  const peakHour = hour.indexOf(Math.max(...hour));
  const peakDay = weekday.indexOf(Math.max(...weekday));
  const nightShare = (hour.slice(22).reduce((a, b) => a + b, 0) + hour.slice(0, 5).reduce((a, b) => a + b, 0)) / Math.max(1, hour.reduce((a, b) => a + b, 0));
  const firstTs = allTimes[0], lastTs = allTimes[allTimes.length - 1];
  const span = Math.max(1, Math.round((Math.min(now, yearEnd) - new Date(dayKey(firstTs) + "T00:00:00").getTime()) / 864e5));

  const totalTokens = tok.input + tok.output + tok.cacheWrite + tok.cacheRead;
  const daysForPace = Math.min(30, span);
  const pace = (tokensLast30 / daysForPace) * 365;

  const scores = {
    "The Orchestrator": subagents / Math.max(1, sessionCount) / 3 + workflows / 10,
    "The Multitasker": maxConc / 4,
    "The Night Owl": nightShare / 0.25,
    "The Marathoner": longest / 36e5 / 6,
    "The Daily Driver": (days.size / span) / 0.7 + streak / 30,
  };
  const builder = top(new Map(Object.entries(scores)))[0][0];

  const stats = {
    version: 1,
    year: YEAR,
    generatedAt: new Date().toISOString().slice(0, 10),
    since: dayKey(firstTs),
    until: dayKey(lastTs),
    daysActive: days.size,
    prompts: prompts.length,
    daysInRange: span,
    tokens: { total: totalTokens, ...tok, warAndPeace: Math.round(tok.output / WAR_AND_PEACE_TOKENS) },
    sessions: { count: sessionCount, hours: Math.round(hoursTotal), longestHours: Math.round((longest / 36e5) * 10) / 10 },
    multitasking: { maxConcurrent: maxConc, date: maxConcAt !== null ? dayKey(maxConcAt) : null },
    models: {
      share: modelShare.map(([name, out]) => ({ name, pct: Math.round((out / outSum) * 100) })),
      timeline: switches,
    },
    team: { subagents, topAgentType: topAgent ? topAgent[0] : null, maxAgentsInSession: maxAgents, workflows },
    tools: toolRank.map(([name, count]) => ({ name, count })),
    skill: topSkill ? { name: topSkill[0] === "custom" ? null : topSkill[0], custom: topSkill[0] === "custom", runs: topSkill[1] } : null,
    rhythm: { peakHour, peakWeekday: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][peakDay], latest, hours: hour },
    streak: { days: streak, endedOn: streakEnd },
    escape: { interrupts, clears, compacts },
    builderType: builder,
    price: { usd: Math.round(cost), unpricedTokens: unpriced, pricesCheckedOn: PRICES.checkedOn },
    forecast: { nextYear: YEAR + 1, tokens: Math.round(pace) },
    monthlyTokens: [...monthTokens.entries()].sort().map(([month, tokens]) => ({ month, tokens })),
  };
  fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(stats, null, 2) + "\n");
  process.stderr.write(`  done in ${Math.round((Date.now() - started) / 1000)}s: ${files.length} files, ${(totalBytes / 1e9).toFixed(1)} GB\n`);
  process.stdout.write(path.resolve(OUT) + "\n");
}

main().catch((e) => { process.stderr.write(`collect failed: ${e.message}\n`); process.exit(1); });
