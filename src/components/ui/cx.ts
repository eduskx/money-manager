// Joins class names and drops falsy parts: cx("a", on && "b") -> "a b".
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
