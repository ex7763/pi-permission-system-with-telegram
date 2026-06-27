import { getExternalPrompter } from "./external-prompter";
import { getPermissionTimeoutMs } from "./timeout-config";

export type PermissionDecisionState =
  | "approved"
  | "approved_for_session"
  | "denied"
  | "denied_with_reason";

export type PermissionPromptDecision = {
  approved: boolean;
  state: PermissionDecisionState;
  denialReason?: string;
  /**
   * True when the decision was made automatically by yolo mode rather than
   * by an interactive user prompt. Used by handlers to emit "auto_approved"
   * rather than "user_approved" in the permissions:decision broadcast.
   */
  autoApproved?: true;
};

export interface PermissionDialogOptions {
  /** AbortSignal to programmatically dismiss the dialog. */
  signal?: AbortSignal;
  /** Pi's ui.select shows a live countdown and auto-dismisses on timeout. */
  timeout?: number;
}

export interface PermissionDecisionUi {
  select(title: string, options: string[], opts?: PermissionDialogOptions): Promise<string | undefined>;
  input(title: string, placeholder?: string, opts?: PermissionDialogOptions): Promise<string | undefined>;
}

const APPROVE_OPTION = "Yes";
const APPROVE_FOR_SESSION_OPTION = "Yes, for this session";
const DENY_OPTION = "No";
const DENY_WITH_REASON_OPTION = "No, provide reason";

export function normalizePermissionDenialReason(
  value: unknown,
): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function createDeniedPermissionDecision(
  denialReason?: string,
): PermissionPromptDecision {
  const normalizedReason = normalizePermissionDenialReason(denialReason);
  return normalizedReason
    ? {
        approved: false,
        state: "denied_with_reason",
        denialReason: normalizedReason,
      }
    : {
        approved: false,
        state: "denied",
      };
}

export function isPermissionDecisionState(
  value: unknown,
): value is PermissionDecisionState {
  return (
    value === "approved" ||
    value === "approved_for_session" ||
    value === "denied" ||
    value === "denied_with_reason"
  );
}

export interface RequestPermissionOptions {
  /** Override the "for this session" option label (e.g. to show the suggested pattern). */
  sessionLabel?: string;
}

export async function requestPermissionDecisionFromUi(
  ui: PermissionDecisionUi,
  title: string,
  message: string,
  options?: RequestPermissionOptions,
): Promise<PermissionPromptDecision> {
  // Per-dialog timeout is enforced inside _dialogBody via ui.select's
  // built-in `timeout` option (pi shows a live countdown and dismisses
  // the dialog when it fires). No outer race needed.
  let timeoutMs = 0;
  try {
    const v = await getPermissionTimeoutMs();
    if (Number.isFinite(v) && v > 0) timeoutMs = v;
  } catch {
    // keep timeoutMs = 0 (disabled)
  }
  return _dialogBody(ui, title, message, options, timeoutMs);
}

async function _dialogBody(
  ui: PermissionDecisionUi,
  title: string,
  message: string,
  options?: RequestPermissionOptions,
  timeoutMs: number = 0,
): Promise<PermissionPromptDecision> {
  // External prompter override — see src/external-prompter.ts.
  // Falls back to the local TUI on undefined or thrown error so the
  // companion extension can degrade gracefully (e.g. Telegram offline).
  const external = getExternalPrompter();
  if (external) {
    try {
      const decision = await external(ui, title, message, options);
      if (decision !== undefined) return decision;
    } catch {
      // Swallow and fall through to local UI.
    }
  }

  const sessionOption = options?.sessionLabel ?? APPROVE_FOR_SESSION_OPTION;
  const decisionOptions = [
    APPROVE_OPTION,
    sessionOption,
    DENY_OPTION,
    DENY_WITH_REASON_OPTION,
  ] as const;

  // Pi's ui.select with a `timeout` option renders a live countdown and
  // auto-dismisses on expiry — `selected` comes back undefined when that
  // happens, which the default-case at the bottom treats as denied.
  const selectOpts: PermissionDialogOptions = timeoutMs > 0 ? { timeout: timeoutMs } : {};
  const selected = await ui.select(`${title}\n${message}`,
    [...decisionOptions], selectOpts);
  if (selected === undefined) {
    // Timed out — auto-deny with reason.
    return createDeniedPermissionDecision(
      timeoutMs > 0 ? `Auto-denied after ${Math.round(timeoutMs / 1000)}s timeout` : undefined,
    );
  }

  if (selected === APPROVE_OPTION) {
    return {
      approved: true,
      state: "approved",
    };
  }

  if (selected === sessionOption) {
    return {
      approved: true,
      state: "approved_for_session",
    };
  }

  if (selected === DENY_WITH_REASON_OPTION) {
    const denialReason = normalizePermissionDenialReason(
      await ui.input(
        `${title}\nShare why this request was denied (optional).`,
        "Reason shown back to the agent",
      ),
    );

    return createDeniedPermissionDecision(denialReason);
  }

  return createDeniedPermissionDecision();
}
