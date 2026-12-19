import { terminalSummary } from '@/lib/terminal/build';

/** The front-page terminal card's data: a small slice of what /terminal/ shows. */

export const dynamic = 'force-static';
export const revalidate = 60;

export async function GET() {
  return Response.json(await terminalSummary());
}
