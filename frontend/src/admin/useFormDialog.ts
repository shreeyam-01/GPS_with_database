import { useLayoutEffect, useRef } from "react";
import { reveal } from "../focus";

/** A confirmation replaces the form fields. Remember the control's name,
 * since its original DOM node is gone when the operator chooses Back. */
export function useFormDialog(step: string | number | undefined, error: string) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const backTo = useRef<string | null>(null);
  useLayoutEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (backTo.current) {
      const target = node.querySelector<HTMLElement>(`[name="${backTo.current}"]`);
      backTo.current = null;
      reveal(target ?? title.current);
    } else if (error) {
      reveal(node.querySelector<HTMLElement>('[role="alert"]'));
    } else if (step) {
      title.current?.focus({ preventScroll: true });
      node.scrollTop = 0;
    }
  }, [step, error]);
  return { dialog, title, backTo };
}
