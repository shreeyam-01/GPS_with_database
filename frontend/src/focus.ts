/** Announce a newly opened page without shifting its scroll position. */
export function focusHeading(element: HTMLHeadingElement | null) {
  element?.focus({ preventScroll: true });
}

/** Keep the item being read inside the visible part of the rider panel. */
export function reveal(target: HTMLElement | null) {
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "nearest" });
}
