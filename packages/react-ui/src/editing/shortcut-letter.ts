/** The editor's letter shortcuts read the PHYSICAL key, not the layout's
 * character: a non-US layout stands another letter over the same key (the
 * Cyrillic ЙЦУКЕН stands Ctrl+Z as `key === "я"`), so a character
 * comparison never matches the shortcut. The `key` stays the fallback for an
 * event with no `code` (a synthetic keydown in the tests).
 *
 * An AltGr letter arrives as Ctrl+Alt+<letter> on the layouts that stand it:
 * the combination belongs to the character's input, never to a shortcut.
 */
interface ShortcutKeyEvent {
  key: string;
  code?: string;
  altKey?: boolean;
}

/** The letter the shortcut stands (lowercase), or null when the event stands none. */
function shortcutLetter(event: ShortcutKeyEvent): string | null {
  if (event.altKey === true) return null;
  const fromCode = /^Key([A-Z])$/.exec(event.code ?? "");
  if (fromCode !== null) return (fromCode[1] ?? "").toLowerCase();
  const key = event.key.toLowerCase();
  return /^[a-z]$/.test(key) ? key : null;
}

export { shortcutLetter };
export type { ShortcutKeyEvent };
