function formulaCaretPosition(input: HTMLTextAreaElement, caret: number) {
  const style = getComputedStyle(input);
  const mirror = document.createElement("div");
  const properties = [
    "boxSizing",
    "width",
    "borderTopWidth",
    "borderRightWidth",
    "borderBottomWidth",
    "borderLeftWidth",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "fontFamily",
    "fontSize",
    "fontWeight",
    "fontStyle",
    "letterSpacing",
    "lineHeight",
    "textIndent",
    "textTransform",
    "wordSpacing",
    "tabSize",
  ] as const;
  for (const property of properties) mirror.style[property] = style[property];
  Object.assign(mirror.style, {
    position: "fixed",
    visibility: "hidden",
    borderStyle: "solid",
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    top: "0",
    left: "0",
  });
  mirror.textContent = input.value.slice(0, caret);
  const marker = document.createElement("span");
  marker.textContent = input.value.slice(caret) || ".";
  mirror.append(marker);
  document.body.append(mirror);
  const inputRect = input.getBoundingClientRect();
  const markerRect = marker.getClientRects()[0] ?? marker.getBoundingClientRect();
  const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2 || 16;
  const x = inputRect.left + markerRect.left - input.scrollLeft;
  const y = inputRect.top + markerRect.top - input.scrollTop;
  mirror.remove();
  return { x, y, lineHeight };
}

export { formulaCaretPosition };
