/** The editor provider's constants: the embed sandbox + its default
 *  policy, and the selection's awareness publish debounce. */
import type { EmbedSandboxPolicy } from "./models";

/**
 * The embed sandbox (the default when no `embedSandbox` policy is supplied):
 * the empty string — the maximally restrictive `sandbox` value. The embedded
 * content runs with no scripts, no forms, no popups, and an opaque origin:
 * it cannot reach the parent's DOM, state, cookies, or storage (the
 * untrusted-by-default posture over document-authored embed srcs). An
 * interactive or same-origin embed is the consumer's explicit opt-in via
 * the `embedSandbox` policy (e.g. `allow-scripts allow-same-origin` for a
 * trusted app whose own storage must stand); `null` from the policy stands
 * no sandbox at all (a fully trusted embed).
 */
const DEFAULT_EMBED_SANDBOX = "";

const defaultEmbedSandbox: EmbedSandboxPolicy = () => DEFAULT_EMBED_SANDBOX;

/** Debounce between a selection change and its awareness publish. */
const AWARENESS_DEBOUNCE_MS = 50;

export { AWARENESS_DEBOUNCE_MS, DEFAULT_EMBED_SANDBOX, defaultEmbedSandbox };
