import type { Metadata } from 'next';
import Link from 'next/link';
import { Isotype } from '@/components/Logo';
import { inter, serif } from '@/lib/fonts';
import { site } from '@/lib/site';
import './globals.css';

/**
 * The 404 for any URL no route matches. The site has two root layouts (the
 * English and the Spanish edition), so there is no single layout to build a
 * 404 from: this page is a whole document of its own, in both languages.
 */
export const metadata: Metadata = {
  title: `Page not found — ${site.name}`,
  robots: { index: false, follow: true },
};

export default function GlobalNotFound() {
  return (
    <html lang="en" className={`${serif.variable} ${inter.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-paper">
        <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-20">
          <Link href="/" className="flex items-center gap-2.5 text-ink">
            <Isotype className="h-8 w-8" />
            <span className="font-display text-xl font-semibold tracking-[-0.02em]">AI Capital Wire</span>
          </Link>
          <p className="eyebrow mt-12">404</p>
          <h1 className="t-h2 mt-3">This page does not exist.</h1>
          <p className="mt-4 text-lg leading-relaxed text-ink-soft">
            It may have moved, or the link may be wrong.{' '}
            <Link href="/" className="text-accent underline underline-offset-2">
              Go to the front page
            </Link>{' '}
            or the <Link href="/archive" className="text-accent underline underline-offset-2">archive</Link>.
          </p>
          <p lang="es" className="mt-8 border-t border-rule pt-6 text-lg leading-relaxed text-ink-soft">
            Esta página no existe.{' '}
            <Link href="/es" className="text-accent underline underline-offset-2">
              Ir a la portada en español
            </Link>
            .
          </p>
        </main>
      </body>
    </html>
  );
}
