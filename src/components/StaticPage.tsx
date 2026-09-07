import '@/styles/article.css';

/** Shared shell for the standing pages: about, contact, legal. */
export default function StaticPage({
  title,
  intro,
  updated,
  children,
}: {
  title: string;
  intro?: string;
  updated?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-14">
      <h1 className="t-h2 text-balance">{title}</h1>
      {intro && (
        <p className="mt-4 font-display text-xl leading-relaxed text-ink-soft">{intro}</p>
      )}
      {updated && <p className="meta mt-3">Last updated {updated}</p>}
      <div className="article mt-8 border-t-2 border-rule-strong pt-8">{children}</div>
    </div>
  );
}
