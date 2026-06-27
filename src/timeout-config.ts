/**
 * Permission-prompt timeout, configurable through pi's global settings.
 *
 * Reads `~/.pi/agent/settings.json` (or `$PI_CODING_AGENT_DIR/settings.json`).
 * Looked-up keys, in priority order:
 *   1. cfg["pi-permission-system"].permissionTimeoutMs   (canonical)
 *   2. cfg.permissionTimeoutMs                            (legacy top-level)
 *   3. cfg.permissions.timeoutMs                          (legacy nested)
 *
 * Default: 60_000 ms (1 minute).
 * Set to 0, null, or a negative number to disable the timeout.
 *
 * Cached for 5 seconds so repeated prompts don't re-read settings.json.
 */

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export const DEFAULT_PERMISSION_TIMEOUT_MS = 60_000;
const CACHE_MS = 5_000;

let _cache: { at: number; value: number } | null = null;

function piAgentDir(): string {
  return process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
}

function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  return null;
}

/**
 * Returns the permission-prompt timeout in milliseconds.
 * `<= 0` means timeout is disabled — caller should not race against a timer.
 */
export async function getPermissionTimeoutMs(): Promise<number> {
  const now = Date.now();
  if (_cache && now - _cache.at < CACHE_MS) return _cache.value;
  let value: number = DEFAULT_PERMISSION_TIMEOUT_MS;
  try {
    const txt = await readFile(join(piAgentDir(), "settings.json"), "utf8");
    const cfg = JSON.parse(txt);
    const namespaced = asNumber(cfg?.["pi-permission-system"]?.permissionTimeoutMs);
    const direct     = asNumber(cfg?.permissionTimeoutMs);
    const nested     = asNumber(cfg?.permissions?.timeoutMs);
    if (namespaced !== null) value = namespaced;
    else if (direct !== null) value = direct;
    else if (nested !== null) value = nested;
  } catch {
    // settings.json missing or unparseable — keep default.
  }
  _cache = { at: now, value };
  return value;
}

/** Test/lifecycle helper — drops the cache. */
export function invalidatePermissionTimeoutCache(): void {
  _cache = null;
}
