import Link from 'next/link';
import { site } from '@/lib/site';

/**
 * Brand isotype: the two strokes forming the "A" of AI Capital Wire.
 * Drop a traced version of the master SVG in here to replace it exactly.
 *
 * Solid ink on paper, with the brand lime carried by the inner counter only —
 * a full lime mark on a light ground turns fluorescent and drags the whole
 * page back towards the neon look.
 */
export function Isotype({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 44" className={className} aria-hidden focusable="false">
      <path d="M18.6 2h10.8L48 42H36.4L24 14.2 11.6 42H0L18.6 2Z" fill="currentColor" />
      <path d="M24 22.6 32.6 42H15.4L24 22.6Z" className="fill-lime" />
    </svg>
  );
}

/**
 * The masthead. Set in the reading serif at a large size, because a masthead
 * is the publication's name — not a product wordmark.
 */
export default function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      href="/"
      className="flex items-center gap-2.5 text-ink"
      aria-label={`${site.name} home`}
    >
      <Isotype className={compact ? 'h-6 w-6' : 'h-8 w-8'} />
      <span
        className={`font-display font-semibold tracking-[-0.02em] ${
          compact ? 'text-lg' : 'text-xl sm:text-2xl'
        }`}
      >
        AI Capital Wire
      </span>
    </Link>
  );
}
