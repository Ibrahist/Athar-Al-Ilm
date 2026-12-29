import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { flagBool, flagNum, flagStr, parseArgs } from "./args.js";
import { gateFromCorrection } from "./practiceGate.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(CLI_ROOT, "../..");
const GATEWAY_DIR = path.join(REPO_ROOT, "apps/athar-gateway");
const RUN_DIR = path.join(CLI_ROOT, ".run");
const RUN_FILE = path.join(RUN_DIR, "practice.json");
const LOG_DIR = path.join(RUN_DIR, "logs");

const DEFAULT_GATEWAY = "http://127.0.0.1:9091";
const DEFAULT_MUAALEM = "http://127.0.0.1:8001";
const DEFAULT_ENGINE_PORT = 8010;
const DEFAULT_APP_PORT = 8001;
const DEFAULT_GATEWAY_PORT = 9091;
const DEFAULT_MUAALEM_DIR =
  process.env.ATHAR_MUAALEM_DIR ||
  path.join(process.env.HOME || "", "AIO Devs/.worktrees/quran-muaalem/read");

export function printPracticeHelp() {
  console.log(`athar practice — Quran listen/repeat correction via Athar gateway → muaalem

Usage:
  athar practice <command> [flags]

Commands:
  status    Health of gateway + muaalem
  correct   POST audio to /v1/muaalem/correct-recitation and gate advance
  smoke     Download EveryAyah ayah → wav → correct
  up        Start engine, app, gateway (detached)
  down      Stop processes tracked by practice up

Examples:
  athar practice status --json
  athar practice correct --file ./001001.wav --surah 1 --ayah 1 --json
  athar practice correct --stdin --surah 1 --ayah 1 < ./001001.wav
  athar practice smoke --surah 1 --ayah 1 --json
  athar practice up --dry-run
  athar practice up --engine-port 8010 --app-port 8001 --gateway-port 9091
  athar practice down --yes

Global flags:
  --gateway URL     Gateway base (default ${DEFAULT_GATEWAY})
  --muaalem URL     Muaalem app base (default ${DEFAULT_MUAALEM})
  --json            Machine JSON only on stdout
  --dry-run         Print plan; do not change state (up/down/smoke)
  --help            Show this help
`);
}

function fail(message, example) {
  console.error(`Error: ${message}`);
  if (example) console.error(`  ${example}`);
  process.exitCode = 1;
}

function emit(obj, asJson) {
  if (asJson) {
    console.log(JSON.stringify(obj));
    return;
  }
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) console.log(`${k}: ${v.join(",") || "(none)"}`);
    else if (v && typeof v === "object") console.log(`${k}: ${JSON.stringify(v)}`);
    else console.log(`${k}: ${v}`);
  }
}

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, opts);
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text.slice(0, 300) };
  }
  return { ok: res.ok, status: res.status, data };
}

export async function cmdStatus(flags) {
  const gateway = flagStr(flags, "gateway", DEFAULT_GATEWAY).replace(/\/+$/, "");
  const muaalem = flagStr(flags, "muaalem", DEFAULT_MUAALEM).replace(/\/+$/, "");
  const asJson = flagBool(flags, "json");
  const started = Date.now();

  let gatewayBody = null;
  let gatewayOk = false;
  try {
    const g = await fetchJson(`${gateway}/health`);
    gatewayOk = g.ok;
    gatewayBody = g.data;
  } catch (err) {
    gatewayBody = { error: err instanceof Error ? err.message : String(err) };
  }

  let muaalemBody = null;
  let muaalemOk = false;
  try {
    const m = await fetchJson(`${muaalem}/health`);
    muaalemOk = m.ok;
    muaalemBody = m.data;
  } catch (err) {
    muaalemBody = { error: err instanceof Error ? err.message : String(err) };
  }

  const out = {
    ok: gatewayOk && muaalemOk,
    gateway: gatewayOk ? "up" : "down",
    muaalem: muaalemOk ? "up" : "down",
    engine: muaalemBody?.engine_status || "unknown",
    gateway_url: gateway,
    muaalem_url: muaalem,
    duration_ms: Date.now() - started,
  };
  if (asJson) {
    out.gateway_body = gatewayBody;
    out.muaalem_body = muaalemBody;
  }
  emit(out, asJson);
  if (!out.ok) process.exitCode = 1;
}

async function readAudioBuffer(flags) {
  const file = flagStr(flags, "file");
  const useStdin = flagBool(flags, "stdin");
  if (file && useStdin) {
    fail(
      "Pass either --file or --stdin, not both.",
      "athar practice correct --file ./recitation.wav --surah 1 --ayah 1",
    );
    return null;
  }
  if (!file && !useStdin) {
    fail(
      "No audio specified.",
      "athar practice correct --file ./001001.wav --surah 1 --ayah 1 --json",
    );
    return null;
  }
  if (file) {
    if (!existsSync(file)) {
      fail(`File not found: ${file}`, "athar practice correct --file <path.wav>");
      return null;
    }
    return { buf: readFileSync(file), name: path.basename(file) };
  }
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const buf = Buffer.concat(chunks);
  if (!buf.length) {
    fail(
      "stdin was empty.",
      "athar practice correct --stdin --surah 1 --ayah 1 < ./001001.wav",
    );
    return null;
  }
  return { buf, name: "stdin.wav" };
}

export async function cmdCorrect(flags) {
  const gateway = flagStr(flags, "gateway", DEFAULT_GATEWAY).replace(/\/+$/, "");
  const asJson = flagBool(flags, "json");
  const surah = flagNum(flags, "surah", null);
  const ayah = flagNum(flags, "ayah", null);
  const errorRatio = flagNum(flags, "error-ratio", 0.15);
  const started = Date.now();

  const audio = await readAudioBuffer(flags);
  if (!audio) return;

  const form = new FormData();
  form.append(
    "file",
    new Blob([audio.buf], { type: "audio/wav" }),
    audio.name.endsWith(".wav") || audio.name.endsWith(".mp3")
      ? audio.name
      : "recitation.wav",
  );
  form.append("error_ratio", String(errorRatio));
  form.append("rewaya", "hafs");
  form.append("recitation_speed", "murattal");

  let res;
  try {
    res = await fetch(`${gateway}/v1/muaalem/correct-recitation`, {
      method: "POST",
      body: form,
    });
  } catch (err) {
    fail(
      `Gateway unreachable: ${err instanceof Error ? err.message : String(err)}`,
      `athar practice status --gateway ${gateway}`,
    );
    return;
  }

  const body = await res.json().catch(() => ({}));
  const data = body?.data && typeof body.data === "object" ? body.data : body;
  if (!res.ok) {
    emit(
      {
        ok: false,
        http: res.status,
        error: body?.error || body?.message || `http_${res.status}`,
        source: body?.source || "muaalem",
        duration_ms: Date.now() - started,
      },
      asJson,
    );
    process.exitCode = 1;
    return;
  }

  const gate = gateFromCorrection(data, surah, ayah);
  emit(
    {
      ...gate,
      source: body?.source || "muaalem",
      advisory: body?.advisory || undefined,
      http: res.status,
      duration_ms: Date.now() - started,
    },
    asJson,
  );
  if (!gate.ok) process.exitCode = 1;
}

function pad3(n) {
  return String(Number(n)).padStart(3, "0");
}

export async function cmdSmoke(flags) {
  const asJson = flagBool(flags, "json");
  const dryRun = flagBool(flags, "dry-run");
  const surah = flagNum(flags, "surah", null);
  const ayah = flagNum(flags, "ayah", null);
  const reciter = flagStr(flags, "reciter", "Alafasy_128kbps");
  if (surah == null || ayah == null) {
    fail(
      "smoke requires --surah and --ayah.",
      "athar practice smoke --surah 1 --ayah 1 --json",
    );
    return;
  }

  const mp3Name = `${pad3(surah)}${pad3(ayah)}.mp3`;
  const url = `https://everyayah.com/data/${reciter}/${mp3Name}`;
  const work = path.join(tmpdir(), "athar-practice-smoke");
  const mp3Path = path.join(work, mp3Name);
  const wavPath = path.join(work, mp3Name.replace(/\.mp3$/, ".wav"));

  if (dryRun) {
    emit(
      {
        dry_run: true,
        would_download: url,
        would_write: wavPath,
        would_correct: true,
        surah,
        ayah,
      },
      asJson,
    );
    return;
  }

  mkdirSync(work, { recursive: true });
  const dl = await fetch(url);
  if (!dl.ok) {
    fail(
      `EveryAyah download failed (${dl.status}): ${url}`,
      "athar practice smoke --surah 1 --ayah 1 --reciter Alafasy_128kbps",
    );
    return;
  }
  writeFileSync(mp3Path, Buffer.from(await dl.arrayBuffer()));

  const ff = await new Promise((resolve) => {
    const child = spawn(
      "ffmpeg",
      ["-y", "-i", mp3Path, "-ac", "1", "-ar", "16000", wavPath],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    let err = "";
    child.stderr.on("data", (c) => {
      err += c.toString();
    });
    child.on("close", (code) => resolve({ code, err }));
  });
  if (ff.code !== 0 || !existsSync(wavPath)) {
    fail(
      `ffmpeg failed (is ffmpeg installed?): ${ff.err.slice(-200)}`,
      "brew install ffmpeg",
    );
    return;
  }

  await cmdCorrect({
    ...flags,
    file: wavPath,
    surah: String(surah),
    ayah: String(ayah),
  });
}

function readRunState() {
  if (!existsSync(RUN_FILE)) return null;
  try {
    return JSON.parse(readFileSync(RUN_FILE, "utf8"));
  } catch {
    return null;
  }
}

function writeRunState(state) {
  mkdirSync(RUN_DIR, { recursive: true });
  writeFileSync(RUN_FILE, `${JSON.stringify(state, null, 2)}\n`);
}

function clearRunState() {
  if (existsSync(RUN_FILE)) unlinkSync(RUN_FILE);
}

function alive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function spawnDetached(command, args, opts = {}) {
  mkdirSync(LOG_DIR, { recursive: true });
  const logPath = opts.logPath || path.join(LOG_DIR, "practice.log");
  const fd = openSync(logPath, "a");
  const child = spawn(command, args, {
    cwd: opts.cwd || REPO_ROOT,
    env: { ...process.env, ...(opts.env || {}) },
    detached: true,
    stdio: ["ignore", fd, fd],
  });
  child.unref();
  return { pid: child.pid, logPath };
}

export async function cmdUp(flags) {
  const asJson = flagBool(flags, "json");
  const dryRun = flagBool(flags, "dry-run");
  const enginePort = flagNum(flags, "engine-port", DEFAULT_ENGINE_PORT);
  const appPort = flagNum(flags, "app-port", DEFAULT_APP_PORT);
  const gatewayPort = flagNum(flags, "gateway-port", DEFAULT_GATEWAY_PORT);
  const muaalemDir = flagStr(flags, "muaalem-dir", DEFAULT_MUAALEM_DIR);
  const engineBin = path.join(muaalemDir, ".venv/bin/quran-muaalem-engine");
  const appBin = path.join(muaalemDir, ".venv/bin/quran-muaalem-app");
  const gatewayJs = path.join(GATEWAY_DIR, "server.js");

  const plan = {
    engine: { bin: engineBin, port: enginePort },
    app: { bin: appBin, port: appPort, engine_url: `http://127.0.0.1:${enginePort}/predict` },
    gateway: {
      bin: gatewayJs,
      port: gatewayPort,
      muaalem_url: `http://127.0.0.1:${appPort}`,
    },
  };

  if (dryRun) {
    emit({ dry_run: true, would_start: plan, run_file: RUN_FILE }, asJson);
    return;
  }

  if (!existsSync(engineBin) || !existsSync(appBin)) {
    fail(
      `muaalem venv bins missing under ${muaalemDir}`,
      "athar practice up --muaalem-dir /path/to/quran-muaalem",
    );
    return;
  }
  if (!existsSync(gatewayJs)) {
    fail(`gateway missing: ${gatewayJs}`, "run from Athar Al Ilm repo");
    return;
  }

  const existing = readRunState();
  if (existing?.pids) {
    const still = Object.entries(existing.pids).filter(([, pid]) => alive(pid));
    if (still.length) {
      emit(
        {
          ok: true,
          already: true,
          pids: Object.fromEntries(still),
          run_file: RUN_FILE,
          hint: "athar practice down --yes",
        },
        asJson,
      );
      return;
    }
  }

  const engine = spawnDetached(
    engineBin,
    [],
    {
      cwd: muaalemDir,
      env: {
        ACCELERATOR: "cpu",
        DTYPE: "float32",
        PORT: String(enginePort),
      },
      logPath: path.join(LOG_DIR, "engine.log"),
    },
  );
  const app = spawnDetached(
    appBin,
    [],
    {
      cwd: muaalemDir,
      env: {
        ENGINE_URL: `http://127.0.0.1:${enginePort}/predict`,
        PORT: String(appPort),
      },
      logPath: path.join(LOG_DIR, "app.log"),
    },
  );
  const gateway = spawnDetached(
    process.execPath,
    [gatewayJs],
    {
      cwd: GATEWAY_DIR,
      env: {
        ATHAR_GATEWAY_HOST: "127.0.0.1",
        ATHAR_GATEWAY_PORT: String(gatewayPort),
        MUAALEM_URL: `http://127.0.0.1:${appPort}`,
        MUAALEM_TIMEOUT_MS: "180000",
      },
      logPath: path.join(LOG_DIR, "gateway.log"),
    },
  );

  const state = {
    started_at: new Date().toISOString(),
    pids: { engine: engine.pid, app: app.pid, gateway: gateway.pid },
    ports: { engine: enginePort, app: appPort, gateway: gatewayPort },
    logs: {
      engine: engine.logPath,
      app: app.logPath,
      gateway: gateway.logPath,
    },
  };
  writeRunState(state);
  emit(
    {
      ok: true,
      started: true,
      pids: state.pids,
      ports: state.ports,
      run_file: RUN_FILE,
      next: "athar practice status --json",
    },
    asJson,
  );
}

export async function cmdDown(flags) {
  const asJson = flagBool(flags, "json");
  const dryRun = flagBool(flags, "dry-run");
  const yes = flagBool(flags, "yes");
  const state = readRunState();
  if (!state?.pids) {
    emit({ ok: true, already: true, message: "no tracked practice processes" }, asJson);
    return;
  }
  if (!yes && !dryRun) {
    fail(
      "Refusing to kill processes without --yes.",
      "athar practice down --yes",
    );
    return;
  }
  if (dryRun) {
    emit({ dry_run: true, would_kill: state.pids, run_file: RUN_FILE }, asJson);
    return;
  }

  const killed = {};
  for (const [name, pid] of Object.entries(state.pids)) {
    if (!alive(pid)) {
      killed[name] = { pid, status: "already_dead" };
      continue;
    }
    try {
      process.kill(pid, "SIGTERM");
      killed[name] = { pid, status: "sigterm" };
    } catch (err) {
      killed[name] = {
        pid,
        status: "error",
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }
  clearRunState();
  emit({ ok: true, killed, run_file: RUN_FILE }, asJson);
}

export async function dispatchPractice(argv) {
  const { _: positional, flags } = parseArgs(argv);
  const cmd = positional[0];

  if (!cmd || flagBool(flags, "help") || cmd === "help") {
    printPracticeHelp();
    return;
  }

  switch (cmd) {
    case "status":
      return cmdStatus(flags);
    case "correct":
      return cmdCorrect(flags);
    case "smoke":
      return cmdSmoke(flags);
    case "up":
      return cmdUp(flags);
    case "down":
      return cmdDown(flags);
    default:
      fail(
        `Unknown practice command: ${cmd}`,
        "athar practice --help",
      );
  }
}
