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
  /** The date the text was last revised, as written by its author. */
  updated?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-10 md:py-14">
      <h1 className="t-h1">{title}</h1>
      {intro && <p className="dek mt-4">{intro}</p>}
      {updated && <p className="meta mt-3">Last revised {updated}</p>}
      <div className="article mt-8 border-t-2 border-rule-strong pt-8">{children}</div>
    </div>
  );
}
