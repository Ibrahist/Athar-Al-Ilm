import { spawn } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  UsageError,
  flagBool,
  flagFloat,
  flagInt,
  flagStr,
  parseArgs,
} from "./args.js";
import { processIdentity } from "./proc.js";
import { gateFromCorrection } from "./practiceGate.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(CLI_ROOT, "../..");
const GATEWAY_DIR = path.join(REPO_ROOT, "apps/athar-gateway");
const RUN_DIR = process.env.ATHAR_CLI_RUN_DIR || path.join(CLI_ROOT, ".run");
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
const EVERYAYAH_BASE = (
  process.env.ATHAR_EVERYAYAH_URL || "https://everyayah.com/data"
).replace(/\/+$/, "");

const STATUS_TIMEOUT_MS = 5000;
const CORRECT_TIMEOUT_MS = 120000;
const DOWNLOAD_TIMEOUT_MS = 60000;
const FFMPEG_TIMEOUT_MS = 120000;

const AUDIO_MIME = { ".wav": "audio/wav", ".mp3": "audio/mpeg" };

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
  --timeout-ms N    Network timeout for correct/status (default ${CORRECT_TIMEOUT_MS} / ${STATUS_TIMEOUT_MS})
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

/** Runs `run(signal)` under a hard deadline that also covers reading the body. */
async function withTimeout(ms, run) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await run(ctrl.signal);
  } catch (err) {
    if (ctrl.signal.aborted) throw new Error(`timed out after ${ms} ms`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function parseJsonOrNull(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function fetchJson(url, opts = {}, ms = STATUS_TIMEOUT_MS) {
  const res = await withTimeout(ms, async (signal) => {
    const r = await fetch(url, { ...opts, signal });
    return { ok: r.ok, status: r.status, text: await r.text() };
  });
  const data = parseJsonOrNull(res.text) ?? { raw: res.text.slice(0, 300) };
  return { ok: res.ok, status: res.status, data };
}

export async function cmdStatus(flags) {
  const gateway = flagStr(flags, "gateway", DEFAULT_GATEWAY).replace(/\/+$/, "");
  const muaalem = flagStr(flags, "muaalem", DEFAULT_MUAALEM).replace(/\/+$/, "");
  const asJson = flagBool(flags, "json");
  const timeoutMs = flagInt(flags, "timeout-ms", {
    fallback: STATUS_TIMEOUT_MS,
    min: 100,
    max: 600000,
  });
  const started = Date.now();

  let gatewayBody = null;
  let gatewayOk = false;
  try {
    const g = await fetchJson(`${gateway}/health`, {}, timeoutMs);
    gatewayOk = g.ok;
    gatewayBody = g.data;
  } catch (err) {
    gatewayBody = { error: err instanceof Error ? err.message : String(err) };
  }

  let muaalemBody = null;
  let muaalemOk = false;
  try {
    const m = await fetchJson(`${muaalem}/health`, {}, timeoutMs);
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

/** Audio for correct: { buf, name, mime } or null after reporting an error. */
function readAudioBuffer(flags) {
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
    const mime = AUDIO_MIME[path.extname(file).toLowerCase()];
    if (!mime) {
      fail(
        `Unsupported audio format: ${path.basename(file)} (use .wav or .mp3).`,
        "ffmpeg -i in.m4a -ac 1 -ar 16000 out.wav",
      );
      return null;
    }
    if (!existsSync(file)) {
      fail(`File not found: ${file}`, "athar practice correct --file <path.wav>");
      return null;
    }
    return { buf: readFileSync(file), name: path.basename(file), mime };
  }
  return { buf: null, name: "stdin.wav", mime: AUDIO_MIME[".wav"] };
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks);
}

export async function cmdCorrect(flags) {
  const gateway = flagStr(flags, "gateway", DEFAULT_GATEWAY).replace(/\/+$/, "");
  const asJson = flagBool(flags, "json");
  const surah = flagInt(flags, "surah", { min: 1, max: 114 });
  const ayah = flagInt(flags, "ayah", { min: 1, max: 286 });
  const errorRatio = flagFloat(flags, "error-ratio", { fallback: 0.15, min: 0, max: 1 });
  const timeoutMs = flagInt(flags, "timeout-ms", {
    fallback: CORRECT_TIMEOUT_MS,
    min: 100,
    max: 600000,
  });
  if (surah == null || ayah == null) {
    throw new UsageError("correct requires --surah (1-114) and --ayah (1-286).");
  }
  const started = Date.now();

  const audio = readAudioBuffer(flags);
  if (!audio) return;
  if (audio.buf === null) {
    audio.buf = await readStdin();
    if (!audio.buf.length) {
      fail(
        "stdin was empty.",
        "athar practice correct --stdin --surah 1 --ayah 1 < ./001001.wav",
      );
      return;
    }
  }

  const form = new FormData();
  form.append(
    "file",
    new Blob([audio.buf], { type: audio.mime }),
    audio.name,
  );
  form.append("error_ratio", String(errorRatio));
  form.append("rewaya", "hafs");
  form.append("recitation_speed", "murattal");

  let res;
  try {
    res = await withTimeout(timeoutMs, async (signal) => {
      const r = await fetch(`${gateway}/v1/muaalem/correct-recitation`, {
        method: "POST",
        body: form,
        signal,
      });
      return { ok: r.ok, status: r.status, text: await r.text() };
    });
  } catch (err) {
    fail(
      `Gateway unreachable: ${err instanceof Error ? err.message : String(err)}`,
      `athar practice status --gateway ${gateway}`,
    );
    return;
  }

  const body = parseJsonOrNull(res.text) ?? {};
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

function runFfmpeg(input, output) {
  return new Promise((resolve) => {
    let stderr = "";
    const child = spawn(
      "ffmpeg",
      ["-y", "-i", input, "-ac", "1", "-ar", "16000", output],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    const timer = setTimeout(() => child.kill("SIGKILL"), FFMPEG_TIMEOUT_MS);
    child.stderr.on("data", (c) => {
      stderr += c.toString();
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({
        ok: false,
        message: err.code === "ENOENT" ? "ffmpeg not found on PATH" : err.message,
      });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        ok: code === 0 && existsSync(output),
        message: stderr.slice(-200),
      });
    });
  });
}

export async function cmdSmoke(flags) {
  const asJson = flagBool(flags, "json");
  const dryRun = flagBool(flags, "dry-run");
  const surah = flagInt(flags, "surah", { min: 1, max: 114 });
  const ayah = flagInt(flags, "ayah", { min: 1, max: 286 });
  const reciter = flagStr(flags, "reciter", "Alafasy_128kbps");
  if (surah == null || ayah == null) {
    throw new UsageError("smoke requires --surah (1-114) and --ayah (1-286).");
  }
  if (!/^[A-Za-z0-9_-]+$/.test(reciter)) {
    throw new UsageError("--reciter must be an EveryAyah folder name.");
  }

  const mp3Name = `${pad3(surah)}${pad3(ayah)}.mp3`;
  const url = `${EVERYAYAH_BASE}/${reciter}/${mp3Name}`;

  if (dryRun) {
    emit(
      {
        dry_run: true,
        would_download: url,
        would_correct: true,
        surah,
        ayah,
      },
      asJson,
    );
    return;
  }

  // Private, unique dir per run; removed when done.
  const work = mkdtempSync(path.join(tmpdir(), "athar-practice-smoke-"));
  try {
    const mp3Path = path.join(work, mp3Name);
    const wavPath = path.join(work, mp3Name.replace(/\.mp3$/, ".wav"));

    const dl = await withTimeout(DOWNLOAD_TIMEOUT_MS, async (signal) => {
      const r = await fetch(url, { signal });
      if (!r.ok) return { ok: false, status: r.status };
      return { ok: true, bytes: Buffer.from(await r.arrayBuffer()) };
    });
    if (!dl.ok) {
      fail(
        `EveryAyah download failed (${dl.status}): ${url}`,
        "athar practice smoke --surah 1 --ayah 1 --reciter Alafasy_128kbps",
      );
      return;
    }
    writeFileSync(mp3Path, dl.bytes);

    const ff = await runFfmpeg(mp3Path, wavPath);
    if (!ff.ok) {
      fail(
        `ffmpeg failed (${ff.message || "no output"}). Is ffmpeg installed?`,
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
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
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

/** Resolves once the child has spawned; rejects on spawn error (e.g. EACCES). */
function spawnDetached(command, args, opts = {}) {
  mkdirSync(LOG_DIR, { recursive: true });
  const logPath = opts.logPath || path.join(LOG_DIR, "practice.log");
  const fd = openSync(logPath, "a");
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: opts.cwd || REPO_ROOT,
      env: { ...process.env, ...(opts.env || {}) },
      detached: true,
      stdio: ["ignore", fd, fd],
    });
    child.once("spawn", () => {
      closeSync(fd);
      child.unref();
      resolve({ pid: child.pid, logPath });
    });
    child.once("error", (err) => {
      closeSync(fd);
      reject(err);
    });
  });
}

export async function cmdUp(flags) {
  const asJson = flagBool(flags, "json");
  const dryRun = flagBool(flags, "dry-run");
  const enginePort = flagInt(flags, "engine-port", { fallback: DEFAULT_ENGINE_PORT, min: 1, max: 65535 });
  const appPort = flagInt(flags, "app-port", { fallback: DEFAULT_APP_PORT, min: 1, max: 65535 });
  const gatewayPort = flagInt(flags, "gateway-port", { fallback: DEFAULT_GATEWAY_PORT, min: 1, max: 65535 });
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

  const specs = {
    engine: {
      command: engineBin,
      args: [],
      opts: {
        cwd: muaalemDir,
        env: { ACCELERATOR: "cpu", DTYPE: "float32", PORT: String(enginePort) },
        logPath: path.join(LOG_DIR, "engine.log"),
      },
    },
    app: {
      command: appBin,
      args: [],
      opts: {
        cwd: muaalemDir,
        env: {
          ENGINE_URL: `http://127.0.0.1:${enginePort}/predict`,
          PORT: String(appPort),
        },
        logPath: path.join(LOG_DIR, "app.log"),
      },
    },
    gateway: {
      command: process.execPath,
      args: [gatewayJs],
      opts: {
        cwd: GATEWAY_DIR,
        env: {
          ATHAR_GATEWAY_HOST: "127.0.0.1",
          ATHAR_GATEWAY_PORT: String(gatewayPort),
          MUAALEM_URL: `http://127.0.0.1:${appPort}`,
          MUAALEM_TIMEOUT_MS: "180000",
        },
        logPath: path.join(LOG_DIR, "gateway.log"),
      },
    },
  };

  const started = {};
  try {
    for (const [name, spec] of Object.entries(specs)) {
      started[name] = await spawnDetached(spec.command, spec.args, spec.opts);
    }
  } catch (err) {
    for (const s of Object.values(started)) {
      try {
        process.kill(s.pid, "SIGTERM");
      } catch {
        /* already gone */
      }
    }
    fail(
      `Failed to start practice process: ${err instanceof Error ? err.message : String(err)}`,
      `check permissions for the muaalem venv bins and logs under ${LOG_DIR}`,
    );
    return;
  }

  const pids = Object.fromEntries(Object.entries(started).map(([n, s]) => [n, s.pid]));
  const identities = Object.fromEntries(
    Object.entries(pids).map(([n, pid]) => [n, processIdentity(pid)]),
  );
  const state = {
    started_at: new Date().toISOString(),
    pids,
    identities,
    ports: { engine: enginePort, app: appPort, gateway: gatewayPort },
    logs: Object.fromEntries(Object.entries(started).map(([n, s]) => [n, s.logPath])),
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
    // Pids get reused: only signal when the live process matches what `up` recorded.
    const recorded = state.identities?.[name];
    if (!recorded) {
      killed[name] = { pid, status: "skipped", reason: "no_recorded_identity" };
      continue;
    }
    if (processIdentity(pid) !== recorded) {
      killed[name] = { pid, status: "skipped", reason: "identity_mismatch" };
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

  try {
    switch (cmd) {
      case "status":
        return await cmdStatus(flags);
      case "correct":
        return await cmdCorrect(flags);
      case "smoke":
        return await cmdSmoke(flags);
      case "up":
        return await cmdUp(flags);
      case "down":
        return await cmdDown(flags);
      default:
        return fail(`Unknown practice command: ${cmd}`, "athar practice --help");
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    fail(message, err instanceof UsageError ? "athar practice --help" : undefined);
  }
}
