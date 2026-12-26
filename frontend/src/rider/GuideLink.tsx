import { Link, useCanGoBack, useLocation, useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";

declare module "@tanstack/react-router" {
  interface HistoryState {
    fromRider?: boolean;
  }
}

type Props = {
  to: "/fares" | "/offline" | "/contribute";
  className?: string;
  item?: string;
  children: ReactNode;
};

/** Only a link from the map has a known return destination. A shared
 * guide URL should still open with a link to the public map. */
export function GuideLink({ to, className, item, children }: Props) {
  return (
    <Link to={to} className={className} data-item={item} state={{ fromRider: true }}>
      {children}
    </Link>
  );
}

export function useRiderBack() {
  const router = useRouter();
  const fromRider = useLocation({ select: (location) => location.state.fromRider });
  const canGoBack = useCanGoBack();
  return fromRider && canGoBack && window.history.length > 1
    ? () => router.history.back()
    : undefined;
}
