import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import { isExternalHref, go } from './marketing';

type Props = AnchorHTMLAttributes<HTMLAnchorElement> & { href: string };

/** Real crawlable `<a href>` that uses SPA navigation for internal public routes. */
export function PublicLink({ href, onClick, target, ...props }: Props) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented) return;
    if (event.button !== 0 || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    if (target && target !== '_self') return;
    if (isExternalHref(href)) return;
    event.preventDefault();
    go(href);
  };
  return <a href={href} target={target} onClick={handleClick} {...props} />;
}
