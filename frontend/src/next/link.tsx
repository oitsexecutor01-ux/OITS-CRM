import type { AnchorHTMLAttributes } from "react";
import { navigate } from "./navigation";
export default function Link({ href, onClick, children, prefetch: _prefetch, replace, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; prefetch?: boolean; replace?: boolean }) {
  return <a {...props} href={href} onClick={event => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || props.target || props.download || !href.startsWith("/") || href.startsWith("//") || href.startsWith("/api/")) return;
    event.preventDefault(); navigate(href, replace);
  }}>{children}</a>;
}
