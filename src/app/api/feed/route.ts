import { articles } from '@/lib/terminal/build';

/** The latest articles, for the terminal's "Latest from AI Capital Wire" panel. */

export const dynamic = 'force-static';
export const revalidate = 300;

export async function GET() {
  return Response.json(await articles());
}
