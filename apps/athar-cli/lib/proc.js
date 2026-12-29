import { execFileSync } from "node:child_process";

/**
 * Start time + full command line for a pid, or null when unknown.
 * Used to confirm a tracked pid still belongs to the process we started
 * before sending a signal (pids get reused).
 */
export function processIdentity(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    const out = execFileSync(
      "ps",
      ["-ww", "-p", String(pid), "-o", "lstart=", "-o", "command="],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 3000 },
    );
    return out.trim() || null;
  } catch {
    return null;
  }
}
