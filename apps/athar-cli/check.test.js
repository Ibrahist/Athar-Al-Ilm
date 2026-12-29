import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, chmodSync, readFileSync, existsSync } from "node:fs";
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
} from "./lib/args.js";
import {
  correctionMatchesTarget,
  gateFromCorrection,
  wordIndicesFromMuaalemErrors,
} from "./lib/practiceGate.js";
import { processIdentity } from "./lib/proc.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.join(__dirname, "bin/athar.js");

test("parseArgs supports equals, value, and booleans", () => {
  const a = parseArgs([
    "correct",
    "--file",
    "./a.wav",
    "--surah=1",
    "--json",
    "--no-dry-run",
  ]);
  assert.deepEqual(a._, ["correct"]);
  assert.equal(flagStr(a.flags, "file"), "./a.wav");
  assert.equal(flagInt(a.flags, "surah"), 1);
  assert.equal(flagBool(a.flags, "json"), true);
  assert.equal(flagBool(a.flags, "dry-run"), false);
});

test("boolean flags do not swallow the subcommand", () => {
  const before = parseArgs(["--json", "status", "--gateway", "http://x"]);
  assert.deepEqual(before._, ["status"]);
  assert.equal(flagBool(before.flags, "json"), true);
  assert.equal(flagStr(before.flags, "gateway"), "http://x");

  const yes = parseArgs(["down", "--yes", "--json"]);
  assert.deepEqual(yes._, ["down"]);
  assert.equal(flagBool(yes.flags, "yes"), true);
});

test("numeric flags are validated, not silently defaulted", () => {
  const f = parseArgs(["--surah", "abc", "--ayah", "1.5", "--error-ratio", "x", "--port", "9"]).flags;
  assert.throws(() => flagInt(f, "surah", { min: 1, max: 114 }), UsageError);
  assert.throws(() => flagInt(f, "ayah", { min: 1, max: 286 }), UsageError);
  assert.throws(() => flagFloat(f, "error-ratio", { min: 0, max: 1 }), UsageError);
  assert.throws(() => flagInt(parseArgs(["--surah", "115"]).flags, "surah", { min: 1, max: 114 }), UsageError);
  assert.throws(() => flagInt(parseArgs(["--surah"]).flags, "surah", { min: 1, max: 114 }), UsageError);
  assert.equal(flagInt(f, "missing", { fallback: 7 }), 7);
  assert.equal(flagInt(f, "port", { min: 1, max: 65535 }), 9);
});

test("gate allows clear match and blocks wrong ayah", () => {
  const clear = {
    start: { sura_idx: 1, aya_idx: 1, uthmani_word_idx: 0 },
    end: { sura_idx: 1, aya_idx: 1, uthmani_word_idx: 4 },
    uthmani_text: "بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ",
    errors: [],
  };
  const g1 = gateFromCorrection(clear, 1, 1);
  assert.equal(g1.ok, true);
  assert.equal(g1.advance, "allow");
  assert.equal(g1.reason, undefined);

  const wrong = {
    ...clear,
    start: { ...clear.start, aya_idx: 2 },
  };
  assert.equal(correctionMatchesTarget(wrong, 1, 1), false);
  const g2 = gateFromCorrection(wrong, 1, 1);
  assert.equal(g2.ok, false);
  assert.equal(g2.advance, "block");
  assert.equal(g2.reason, "ayah_mismatch");
});

test("gate fails closed on missing errors array or missing target", () => {
  const clear = {
    start: { sura_idx: 1, aya_idx: 1, uthmani_word_idx: 0 },
    uthmani_text: "بِسْمِ ٱللَّهِ",
  };
  const noErrors = gateFromCorrection(clear, 1, 1);
  assert.equal(noErrors.ok, false);
  assert.equal(noErrors.reason, "malformed_response");

  const noTarget = gateFromCorrection({ ...clear, errors: [] }, null, null);
  assert.equal(noTarget.ok, false);
  assert.equal(noTarget.reason, "target_required");

  const withErrors = gateFromCorrection({ ...clear, errors: [{ uthmani_pos: [0, 5] }] }, 1, 1);
  assert.equal(withErrors.ok, false);
  assert.equal(withErrors.reason, "recitation_errors");
  assert.deepEqual(withErrors.wrong_words, [1]);
});

test("wordIndicesFromMuaalemErrors maps char span", () => {
  const result = {
    start: { sura_idx: 1, aya_idx: 1, uthmani_word_idx: 0 },
    end: { sura_idx: 1, aya_idx: 1, uthmani_word_idx: 4 },
    uthmani_text: "بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ",
    errors: [{ uthmani_pos: [0, 5] }],
  };
  assert.deepEqual(wordIndicesFromMuaalemErrors(result), [1]);
});

function startStub(handler) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      seen.push({ url: req.url, headers: req.headers, body: body.toString("latin1") });
      handler(req, res, body);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        base: `http://127.0.0.1:${server.address().port}`,
        seen,
        close: () =>
          new Promise((r) => {
            server.closeAllConnections();
            server.close(() => r());
          }),
      });
    });
  });
}

const json = (obj, status = 200) => (req, res) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(obj));
};

async function closedPortBase() {
  const s = await startStub(() => {});
  await s.close();
  return s.base;
}

function runCli(args, { env = {}, input = null, runDir } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, ...args], {
      env: { ...process.env, ATHAR_CLI_RUN_DIR: runDir, ...env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c) => (stdout += c));
    child.stderr.on("data", (c) => (stderr += c));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    if (input) child.stdin.end(input);
    else child.stdin.end();
  });
}

function tempRunDir(t) {
  const dir = mkdtempSync(path.join(tmpdir(), "athar-cli-test-run-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function tempFile(t, name, bytes) {
  const dir = mkdtempSync(path.join(tmpdir(), "athar-cli-test-audio-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, name);
  writeFileSync(file, bytes);
  return file;
}

test("practice honours subcommand after --json (status prints JSON)", async (t) => {
  const dead = await closedPortBase();
  const r = await runCli(["practice", "--json", "status", "--gateway", dead, "--muaalem", dead], {
    runDir: tempRunDir(t),
  });
  assert.equal(r.code, 1);
  const body = JSON.parse(r.stdout);
  assert.equal(body.gateway, "down");
  assert.equal(body.muaalem, "down");
});

test("correct rejects non-numeric and out-of-range targets", async (t) => {
  const file = tempFile(t, "a.wav", "RIFF");
  const bad = await runCli(["practice", "correct", "--file", file, "--surah", "abc", "--ayah", "1", "--json"], {
    runDir: tempRunDir(t),
  });
  assert.equal(bad.code, 1);
  assert.match(bad.stderr, /must be a whole number/);

  const range = await runCli(["practice", "correct", "--file", file, "--surah", "115", "--ayah", "1"], {
    runDir: tempRunDir(t),
  });
  assert.equal(range.code, 1);
  assert.match(range.stderr, /between 1 and 114/);

  const missing = await runCli(["practice", "correct", "--file", file, "--json"], { runDir: tempRunDir(t) });
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /requires --surah/);
});

test("correct rejects unsupported audio formats", async (t) => {
  const file = tempFile(t, "clip.webm", "webm");
  const r = await runCli(["practice", "correct", "--file", file, "--surah", "1", "--ayah", "1"], {
    runDir: tempRunDir(t),
  });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /Unsupported audio format/);
});

test("correct sends mp3 with audio/mpeg and advances on a clean match", async (t) => {
  const stub = await startStub(json({
    source: "muaalem",
    advisory: "Assistive only.",
    data: {
      errors: [],
      start: { sura_idx: 1, aya_idx: 1, uthmani_word_idx: 0 },
      end: { sura_idx: 1, aya_idx: 1, uthmani_word_idx: 4 },
      uthmani_text: "بِسْمِ ٱللَّهِ",
    },
  }));
  t.after(() => stub.close());
  const file = tempFile(t, "001001.mp3", Buffer.from("ID3"));
  const r = await runCli(
    ["practice", "correct", "--file", file, "--surah", "1", "--ayah", "1", "--gateway", stub.base, "--json"],
    { runDir: tempRunDir(t) },
  );
  assert.equal(r.code, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.ok, true);
  assert.equal(out.advance, "allow");
  assert.equal(stub.seen.length, 1);
  assert.match(stub.seen[0].body, /Content-Type: audio\/mpeg/);
  assert.match(stub.seen[0].body, /filename="001001\.mp3"/);
});

test("correct fails closed when the gateway omits the errors array", async (t) => {
  const stub = await startStub(json({ source: "muaalem", data: { start: { sura_idx: 1, aya_idx: 1 } } }));
  t.after(() => stub.close());
  const file = tempFile(t, "a.wav", "RIFF");
  const r = await runCli(
    ["practice", "correct", "--file", file, "--surah", "1", "--ayah", "1", "--gateway", stub.base, "--json"],
    { runDir: tempRunDir(t) },
  );
  assert.equal(r.code, 1);
  const out = JSON.parse(r.stdout);
  assert.equal(out.ok, false);
  assert.equal(out.reason, "malformed_response");
  assert.equal(out.advance, "block");
});

test("correct gives up on a hung gateway within --timeout-ms", async (t) => {
  const stub = await startStub((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.write("{");
  });
  t.after(() => stub.close());
  const file = tempFile(t, "a.wav", "RIFF");
  const started = Date.now();
  const r = await runCli(
    ["practice", "correct", "--file", file, "--surah", "1", "--ayah", "1", "--gateway", stub.base, "--timeout-ms", "300"],
    { runDir: tempRunDir(t) },
  );
  assert.equal(r.code, 1);
  assert.match(r.stderr, /timed out after 300 ms/);
  assert.ok(Date.now() - started < 10000);
});

test("smoke reports a missing ffmpeg instead of crashing", async (t) => {
  const everyayah = await startStub((req, res) => {
    res.writeHead(200, { "content-type": "audio/mpeg" });
    res.end(Buffer.from("ID3fake"));
  });
  t.after(() => everyayah.close());
  const emptyPath = mkdtempSync(path.join(tmpdir(), "athar-cli-test-nopath-"));
  t.after(() => rmSync(emptyPath, { recursive: true, force: true }));
  const r = await runCli(["practice", "smoke", "--surah", "1", "--ayah", "1", "--json"], {
    runDir: tempRunDir(t),
    env: { ATHAR_EVERYAYAH_URL: `${everyayah.base}/data`, PATH: emptyPath, ATHAR_MUAALEM_DIR: emptyPath },
  });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /ffmpeg not found on PATH/);
  assert.ok(!/Unhandled|at Socket|at ChildProcess/.test(r.stderr));
});

test("smoke validates the reciter folder name", async (t) => {
  const r = await runCli(["practice", "smoke", "--surah", "1", "--ayah", "1", "--reciter", "../etc"], {
    runDir: tempRunDir(t),
  });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /EveryAyah folder name/);
});

test("up reports spawn failures without crashing or writing state", async (t) => {
  const muaalemDir = mkdtempSync(path.join(tmpdir(), "athar-cli-test-venv-"));
  t.after(() => rmSync(muaalemDir, { recursive: true, force: true }));
  const bin = path.join(muaalemDir, ".venv/bin");
  mkdirSync(bin, { recursive: true });
  for (const name of ["quran-muaalem-engine", "quran-muaalem-app"]) {
    const file = path.join(bin, name);
    writeFileSync(file, "#!/bin/sh\nexit 0\n");
    chmodSync(file, 0o644);
  }
  const runDir = tempRunDir(t);
  const r = await runCli(["practice", "up", "--muaalem-dir", muaalemDir], { runDir });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /Failed to start practice process/);
  assert.equal(existsSync(path.join(runDir, "practice.json")), false);
});

test("up validates port flags", async (t) => {
  const r = await runCli(["practice", "up", "--dry-run", "--engine-port", "70000"], {
    runDir: tempRunDir(t),
  });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /between 1 and 65535/);
});

test("down only signals a process whose identity matches what up recorded", async (t) => {
  const runDir = tempRunDir(t);
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    stdio: "ignore",
  });
  const exited = new Promise((r) => child.once("exit", (code, signal) => r({ code, signal })));
  t.after(() => {
    try {
      child.kill("SIGKILL");
    } catch {
      /* gone */
    }
  });
  await new Promise((r) => setTimeout(r, 200));
  const runFile = path.join(runDir, "practice.json");

  writeFileSync(
    runFile,
    JSON.stringify({ pids: { gateway: child.pid }, identities: { gateway: "not the real identity" } }),
  );
  const skipped = await runCli(["practice", "down", "--yes", "--json"], { runDir });
  assert.equal(skipped.code, 0, skipped.stderr);
  assert.equal(JSON.parse(skipped.stdout).killed.gateway.reason, "identity_mismatch");
  assert.equal(child.exitCode, null);
  assert.equal(child.signalCode, null);

  const identity = processIdentity(child.pid);
  assert.ok(identity, "ps should report the test child");
  writeFileSync(
    runFile,
    JSON.stringify({ pids: { gateway: child.pid }, identities: { gateway: identity } }),
  );
  const killed = await runCli(["practice", "down", "--yes", "--json"], { runDir });
  assert.equal(killed.code, 0, killed.stderr);
  assert.equal(JSON.parse(killed.stdout).killed.gateway.status, "sigterm");
  assert.equal((await exited).signal, "SIGTERM");
});

test("down without recorded identity refuses to signal", async (t) => {
  const runDir = tempRunDir(t);
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  t.after(() => child.kill("SIGKILL"));
  await new Promise((r) => setTimeout(r, 200));
  writeFileSync(path.join(runDir, "practice.json"), JSON.stringify({ pids: { gateway: child.pid } }));
  const r = await runCli(["practice", "down", "--yes", "--json"], { runDir });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).killed.gateway.reason, "no_recorded_identity");
  assert.equal(child.exitCode, null);
  assert.equal(child.signalCode, null);
});

test("down refuses without --yes", async (t) => {
  const runDir = tempRunDir(t);
  writeFileSync(path.join(runDir, "practice.json"), JSON.stringify({ pids: { gateway: 999999 } }));
  const r = await runCli(["practice", "down"], { runDir });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /without --yes/);
  assert.ok(readFileSync(path.join(runDir, "practice.json"), "utf8").includes("999999"));
});
