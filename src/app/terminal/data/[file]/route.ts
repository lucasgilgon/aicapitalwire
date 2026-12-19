import { articles, brief, capex, official, gpr, history1y, marketSnapshot, news, staticFiles } from '@/lib/terminal/build';
import { infraJson } from '@/lib/infra';

/**
 * /terminal/data/*.json — the files ACW://TERMINAL loads at boot, built from
 * live delayed data and regenerated every five minutes. Between refreshes the
 * page polls /api/quotes/ every minute for prices.
 */

export const dynamic = 'force-static';
export const revalidate = 300;
export const dynamicParams = false;

const builders: Record<string, () => Promise<unknown>> = {
  'market_snapshot.json': marketSnapshot,
  'history_1y.json': history1y,
  'gpr.json': gpr,
  'brief.json': brief,
  'news.json': news,
  'articles.json': articles,
  'capex.json': capex,
  'cofer.json': async () => staticFiles.cofer,
  'official.json': official,
  // The AI-infrastructure tracker: the same file the /ai-infrastructure/ page reads.
  'infra.json': infraJson,
};

export function generateStaticParams() {
  return Object.keys(builders).map((file) => ({ file }));
}

export async function GET(_req: Request, ctx: RouteContext<'/terminal/data/[file]'>) {
  const { file } = await ctx.params;
  const build = builders[file];
  if (!build) return new Response('Not found', { status: 404 });
  const body = await build();
  if (!body) return Response.json({ error: 'upstream_failed' }, { status: 503 });
  return Response.json(body);
}
