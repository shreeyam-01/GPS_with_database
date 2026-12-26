/** Announce a newly opened page without shifting its scroll position. */
export function focusHeading(element: HTMLHeadingElement | null) {
  element?.focus({ preventScroll: true });
}

/** Keep the item being read inside the visible part of the rider panel. */
export function reveal(target: HTMLElement | null) {
  target?.focus({ preventScroll: true });
  showFeedback(target);
}

/** Reveal a new result without stealing focus from the form field. */
export function showFeedback(target: HTMLElement | null) {
  target?.scrollIntoView({ block: "nearest" });
}

/** An expanded section at the bottom of a sheet can look like a dead
 * button. Keep its control visible and make room for the first results. */
export function showBelow(control: HTMLElement) {
  requestAnimationFrame(() => {
    const body = control.closest<HTMLElement>(".panel-body, .modal-scroll, .account-page");
    if (!body) return;
    const viewport = body.getBoundingClientRect();
    const rect = (control.querySelector("summary") ?? control).getBoundingClientRect();
    if (rect.bottom > viewport.bottom - 145 && rect.bottom > viewport.top)
      control.scrollIntoView({ block: "start" });
  });
}
