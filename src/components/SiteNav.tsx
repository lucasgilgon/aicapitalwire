'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';

interface NavItem {
  href: string;
  label: string;
  /** Set on a link to the other edition, so it is announced in its own language. */
  lang?: string;
}

const trim = (path: string) => (path.length > 1 ? path.replace(/\/+$/, '') : path);

/**
 * ACW://TERMINAL is a static app in public/, outside the router: it gets a
 * plain link and a full page load.
 */
const outsideRouter = (href: string) => href === '/terminal';

/**
 * The section navigation, and the disclosure that holds it on small screens.
 *
 * On a phone it is a push-down panel rather than an overlay, so there is no
 * focus to trap and nothing behind it to lock: the menu button toggles it,
 * Escape closes it and hands focus back to the button, and following a link
 * closes it. From `md` up the list is simply shown and the button is gone.
 *
 * Without JavaScript the panel stays closed; the footer carries the same
 * links, so nothing becomes unreachable.
 */
export default function SiteNav({
  logo,
  tagline,
  items,
  utility,
  sectionOf,
}: {
  logo: ReactNode;
  tagline: string;
  items: NavItem[];
  utility: NavItem[];
  /** Article slug → its section's href, so an article lights up its section. */
  sectionOf: Record<string, string>;
}) {
  const pathname = trim(usePathname() ?? '/');
  const [open, setOpen] = useState(false);
  const [openedAt, setOpenedAt] = useState(pathname);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);

  // Following a link closes the menu. Adjusting state during render when the
  // route changes, rather than in an effect, avoids a frame with it still open.
  if (open && openedAt !== pathname) {
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>('a')?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const slug = pathname.split('/')[1] ?? '';
  const current = (href: string) => {
    const target = trim(href);
    if (pathname === target || pathname.startsWith(`${target}/`)) return true;
    return sectionOf[slug] === target;
  };

  return (
    <>
      <div className="flex items-center justify-between gap-4 py-4 md:py-5">
        <div className="flex min-w-0 items-center gap-5">
          {logo}
          <p className="meta hidden border-l border-rule pl-5 lg:block">{tagline}</p>
        </div>

        <ul className="meta hidden items-center gap-5 md:flex">
          {utility.map((item) => (
            <li key={item.href}>
              <Link href={item.href} lang={item.lang} hrefLang={item.lang} className="hover:text-ink">
                {item.label}
              </Link>
            </li>
          ))}
          <li>
            <a href="/feed.xml" className="hover:text-ink">
              RSS
            </a>
          </li>
        </ul>

        <button
          ref={button}
          type="button"
          className="-mr-2 flex min-h-11 min-w-11 items-center gap-2 px-2 text-sm font-semibold text-ink md:hidden"
          aria-expanded={open}
          aria-controls="site-menu"
          onClick={() => {
            setOpenedAt(pathname);
            setOpen((o) => !o);
          }}
        >
          <svg viewBox="0 0 20 20" className="h-5 w-5" aria-hidden="true" focusable="false">
            {open ? (
              <path d="M4 4l12 12M16 4L4 16" stroke="currentColor" strokeWidth="1.75" />
            ) : (
              <path d="M3 5.5h14M3 10h14M3 14.5h14" stroke="currentColor" strokeWidth="1.75" />
            )}
          </svg>
          {open ? 'Close' : 'Menu'}
        </button>
      </div>

      <nav
        ref={panel}
        id="site-menu"
        aria-label="Main"
        className={`${open ? 'block' : 'hidden'} border-t border-rule pb-3 md:block md:pb-0`}
      >
        <ul className="-mx-3 flex flex-col md:flex-row md:flex-wrap md:items-center">
          {items.map((item) => (
            <li key={item.href} className="border-b border-rule md:border-0">
              {outsideRouter(item.href) ? (
                <a href={`${item.href}/`} className="nav-link">
                  {item.label}
                </a>
              ) : (
                <Link
                  href={item.href}
                  className="nav-link"
                  aria-current={current(item.href) ? 'page' : undefined}
                >
                  {item.label}
                </Link>
              )}
            </li>
          ))}
        </ul>
        <ul className="-mx-3 mt-2 flex flex-wrap md:hidden">
          {utility.map((item) => (
            <li key={item.href}>
              <Link href={item.href} lang={item.lang} hrefLang={item.lang} className="nav-link font-normal">
                {item.label}
              </Link>
            </li>
          ))}
          <li>
            <a href="/feed.xml" className="nav-link font-normal">
              RSS
            </a>
          </li>
        </ul>
      </nav>
    </>
  );
}
