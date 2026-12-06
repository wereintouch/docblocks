/**
 * The platform-dependent keyboard stands of the e2e's key presses: darwin's
 * chromium stands the macos's text-editing bindings, where the other
 * platforms stand the Linux's — the same gesture differs by modifier.
 * The editor's own document-level shortcuts take both modifiers (the
 * metaKey || ctrlKey's stand), so only the NATIVE stands (the form
 * controls' text editing, the browser's word selection) stand
 * platform-dependent.
 */

const IS_DARWIN = process.platform === "darwin";

/**
 * The copy's shortcut: darwin's chromium fires the native copy off Meta+C
 * only — Control+C dispatches no copy event there (the selection stays, the
 * clipboard write never happens); every other platform stands Control+C.
 */
function copyShortcut(): string {
  return IS_DARWIN ? "Meta+c" : "Control+c";
}

/**
 * The select-all's key over a native form control (an input's text): darwin
 * stands Meta+A — Control+A there is the line-start's motion (the macos's
 * text-editing convention), so a Control+A's press leaves the caret at the
 * line's head instead of selecting the field's text; every other platform
 * stands Control+A (the native select-all). Over the editor's own editables
 * the document's select-all takes both modifiers — this key stands the
 * form controls only.
 */
function selectAllKey(): string {
  return IS_DARWIN ? "Meta+a" : "Control+a";
}

/**
 * The word-motion's modifier (the Ctrl/Cmd/Option+Arrow's stands): darwin
 * moves / selects by word over Option (Alt) + the arrow, every other
 * platform over Control. For a backward word selection's extension the
 * Shift joins over either stand.
 */
function wordModifier(): "Alt" | "Control" {
  return IS_DARWIN ? "Alt" : "Control";
}

export { copyShortcut, selectAllKey, wordModifier };
