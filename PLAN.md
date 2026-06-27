# @ex7763/pi-permission-system-with-telegram

Fork of [@gotgenes/pi-permission-system][upstream] (16.0.1 baseline)
that exposes a single hook so a companion extension can take over the
permission dialog UI.

[upstream]: https://github.com/gotgenes/pi-packages/tree/main/packages/pi-permission-system

## Why this fork exists

Upstream's `requestPermissionDecisionFromUi` calls `ui.select(...)` and
awaits the local TUI Promise. Nothing on the event bus can short-circuit
it. To route prompts through Telegram, we need a way to intercept the
dialog before it reaches the TUI.

## Diff vs upstream (16.0.1)

Three file additions, one expanded patch — still very small surface area:

| File | Change |
|---|---|
| `src/external-prompter.ts` | **NEW** — module-level registry of one `ExternalPrompter`. `registerExternalPrompter(p)` → unregister. |
| `src/timeout-config.ts` | **NEW** — reads `permissionTimeoutMs` (or `permissions.timeoutMs`) from `~/.pi/agent/settings.json`. Default 60_000 ms. 0 / negative / non-finite ⇒ disabled. 5-second cache. |
| `src/permission-dialog.ts` | Patch `requestPermissionDecisionFromUi`: extracts the dialog body into `_dialogBody`, races it against `setTimeout` derived from `getPermissionTimeoutMs()`. On timeout, resolves to `createDeniedPermissionDecision("Auto-denied after Ns timeout")`. Inside `_dialogBody`: call `getExternalPrompter()` first; if it returns a decision, return that; otherwise fall through to the original `ui.select` flow. |
| `src/service.ts` | Re-export `registerExternalPrompter`, `getPermissionTimeoutMs`, `DEFAULT_PERMISSION_TIMEOUT_MS`, and the relevant types from the public API. |

`package.json` rename: `@gotgenes/pi-permission-system` →
`@ex7763/pi-permission-system-with-telegram`, version reset to `0.1.0`.

## Public API addition

```ts
import { registerExternalPrompter } from "@ex7763/pi-permission-system-with-telegram";

const unreg = registerExternalPrompter(async (ui, title, message, options) => {
  if (!telegramAvailable()) return undefined;        // fall through to TUI
  return askOverTelegram(title, message, options);   // override the dialog
});
pi.on("shutdown", unreg);
```

Returning `undefined` (or throwing) yields gracefully to the local TUI.

## Permission timeout

Set in `~/.pi/agent/settings.json` (canonical, package-namespaced):

```jsonc
{
  "pi-permission-system": {
    "permissionTimeoutMs": 60000   // default 1 minute; 0 / negative disables
  }
}
```

Two legacy forms are still accepted (lower priority): top-level
`permissionTimeoutMs` and `permissions.timeoutMs`.

When the deadline passes with no user input, the dialog is auto-denied
with reason `"Auto-denied after Ns timeout"`. The external prompter, if
present, can see the same deadline via `getPermissionTimeoutMs()` and
clean up its own UI in lockstep.

## Install

```bash
pi remove @gotgenes/pi-permission-system
pi install /Users/hpc/Pion/pi-packages/pi-permission-system
```

Companion extension: `pi-telegram-extension` (in `AI/Playground/`) is
the consumer.

## Upstream sync

When upstream releases a new minor/patch, re-do the three changes above
on top. The patch is small and localized so the merge is cheap. The
`external-prompter.ts` file is independent and rarely needs touching.

## Status

- ✅ Fork copied from npm install at 16.0.1.
- ✅ external-prompter.ts added (~50 LoC).
- ✅ permission-dialog.ts patched (~10 LoC inside requestPermissionDecisionFromUi).
- ✅ service.ts re-exports the hook.
- ⬜ Wired up by pi-telegram-extension (separate project).
- ⬜ Smoke-tested in real session.
