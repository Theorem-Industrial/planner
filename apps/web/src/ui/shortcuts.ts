/** Every desktop shortcut, in one place. The `?` sheet renders this list. */
export const SHORTCUTS: { keys: string; action: string; where: string }[] = [
  { keys: "n", action: "Quick add an item", where: "Everywhere" },
  { keys: "?", action: "Show this list", where: "Everywhere" },
  { keys: "j", action: "Next row", where: "Day, Items" },
  { keys: "k", action: "Previous row", where: "Day, Items" },
  { keys: "x", action: "Mark the focused row done", where: "Day, Items" },
  { keys: "Esc", action: "Close a sheet", where: "Everywhere" },
];

/** True when the key event came from somewhere the user is typing. */
export function isTypingTarget(el: EventTarget | null): boolean {
  const t = el as HTMLElement | null;
  if (!t) return false;
  if (t.isContentEditable) return true;
  if (t.tagName === "INPUT") return (t as HTMLInputElement).type !== "checkbox";
  return t.tagName === "TEXTAREA" || t.tagName === "SELECT";
}
