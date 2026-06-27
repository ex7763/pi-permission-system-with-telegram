/**
 * Pluggable external permission prompter.
 *
 * This fork adds a single hook so a companion extension (e.g. a Telegram
 * UI) can intercept the permission dialog before the local TUI is shown.
 *
 * Contract:
 *   - At most one external prompter is registered at a time (last writer
 *     wins). registerExternalPrompter returns an unregister callable.
 *   - The hook is invoked from `requestPermissionDecisionFromUi`. If the
 *     prompter resolves to a PermissionPromptDecision, that decision is
 *     used and the local TUI dialog is skipped entirely.
 *   - If the prompter returns `undefined` or throws, the original TUI
 *     dialog runs as fallback. This lets the companion extension stay
 *     graceful when its transport is unavailable (e.g. Telegram offline).
 */

import type {
  PermissionDecisionUi,
  PermissionPromptDecision,
  RequestPermissionOptions,
} from "./permission-dialog";

export type ExternalPrompter = (
  ui: PermissionDecisionUi,
  title: string,
  message: string,
  options?: RequestPermissionOptions,
) => Promise<PermissionPromptDecision | undefined>;

/**
 * The registry lives on globalThis, NOT module scope, because pi's
 * extension loader can produce two distinct module instances of this
 * file (one when pi loads the fork via its `pi.extensions` field, one
 * when the companion extension imports it via the `@ex7763/...`
 * specifier through a symlinked node_modules entry). Without the
 * globalThis shim, registerExternalPrompter() writes to instance A
 * and getExternalPrompter() reads from instance B → null → external
 * prompter is silently never invoked.
 */
const REGISTRY_KEY = Symbol.for("@ex7763/pi-permission-system-with-telegram.externalPrompter");
interface Registry { value: ExternalPrompter | null }
function registry(): Registry {
  const g = globalThis as unknown as { [k: symbol]: Registry | undefined };
  let r = g[REGISTRY_KEY];
  if (!r) {
    r = { value: null };
    g[REGISTRY_KEY] = r;
  }
  return r;
}

/**
 * Install the external prompter. Returns an unregister callable.
 * If `p` is the currently-registered prompter, calling the returned
 * function clears the registry; otherwise it is a no-op (someone else
 * has registered in the meantime).
 */
export function registerExternalPrompter(p: ExternalPrompter): () => void {
  registry().value = p;
  return () => {
    const r = registry();
    if (r.value === p) r.value = null;
  };
}

/** Returns the currently-registered external prompter, or null. */
export function getExternalPrompter(): ExternalPrompter | null {
  return registry().value;
}

/** Test/lifecycle helper — clears any registered prompter. */
export function clearExternalPrompter(): void {
  registry().value = null;
}
