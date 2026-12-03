/** The grid's pointer's helper: the pointer event's Y coordinate (the
 * pointer / mouse's `clientY`, the touch's last changed touch's) — the
 * drag's release's commit input (the native event's coordinate over the
 * drag's tracked position's stand). */
function pointerYOf(event: PointerEvent | MouseEvent | TouchEvent): number | null {
  if ("changedTouches" in event) {
    const touches = event.changedTouches;
    const touch = touches[touches.length - 1];
    return touch === null || touch === undefined ? null : touch.clientY;
  }
  return event.clientY;
}

export { pointerYOf };
