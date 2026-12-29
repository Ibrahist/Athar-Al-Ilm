/**
 * Tiny flag parser — no deps. Supports --flag, --flag=value, --flag value, --no-flag.
 * Boolean flags never consume the next token, so `--json status` keeps `status`.
 */
export const BOOLEAN_FLAGS = new Set(["json", "dry-run", "help", "yes", "stdin"]);

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = "UsageError";
  }
}

export function parseArgs(argv) {
  const out = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--") {
      out._.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq !== -1) {
        const key = a.slice(2, eq);
        out.flags[key] = a.slice(eq + 1);
        continue;
      }
      const key = a.slice(2);
      if (key.startsWith("no-")) {
        out.flags[key.slice(3)] = false;
        continue;
      }
      if (BOOLEAN_FLAGS.has(key)) {
        out.flags[key] = true;
        continue;
      }
      const next = argv[i + 1];
      if (next && !next.startsWith("-")) {
        out.flags[key] = next;
        i += 1;
      } else {
        out.flags[key] = true;
      }
      continue;
    }
    if (a.startsWith("-") && a.length > 1) {
      out.flags[a.slice(1)] = true;
      continue;
    }
    out._.push(a);
  }
  return out;
}

export function flagBool(flags, name, fallback = false) {
  if (!(name in flags)) return fallback;
  const v = flags[name];
  if (v === true || v === "true" || v === "1" || v === "yes") return true;
  if (v === false || v === "false" || v === "0" || v === "no") return false;
  return Boolean(v);
}

export function flagStr(flags, name, fallback = "") {
  if (!(name in flags) || flags[name] === true) return fallback;
  return String(flags[name]);
}

/** Whole-number flag. Absent → fallback; present but invalid → UsageError. */
export function flagInt(flags, name, { fallback = null, min = -Infinity, max = Infinity } = {}) {
  if (!(name in flags)) return fallback;
  const raw = typeof flags[name] === "string" ? flags[name].trim() : "";
  if (!/^-?\d+$/.test(raw)) {
    throw new UsageError(`--${name} must be a whole number.`);
  }
  const n = Number(raw);
  if (n < min || n > max) {
    throw new UsageError(`--${name} must be between ${min} and ${max}.`);
  }
  return n;
}

/** Decimal flag. Absent → fallback; present but invalid → UsageError. */
export function flagFloat(flags, name, { fallback = null, min = -Infinity, max = Infinity } = {}) {
  if (!(name in flags)) return fallback;
  const raw = typeof flags[name] === "string" ? flags[name].trim() : "";
  if (!/^-?\d+(\.\d+)?$/.test(raw)) {
    throw new UsageError(`--${name} must be a number.`);
  }
  const n = Number(raw);
  if (n < min || n > max) {
    throw new UsageError(`--${name} must be between ${min} and ${max}.`);
  }
  return n;
}
