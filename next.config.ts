import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";

/**
 * Articles whose address was shortened (or otherwise changed): each old slug
 * redirects permanently to its new one, so links, bookmarks and rankings
 * follow the piece. The office reads the same file so it never reuses an old
 * slug. Edition "es" lives under /es/.
 */
type Movida = { edicion: "en" | "es"; de: string; a: string };
const movidas: Movida[] = JSON.parse(
  readFileSync(join(process.cwd(), "content/redirecciones.json"), "utf8"),
).articulos;

const nextConfig: NextConfig = {
  // The WordPress permalinks were /slug/, so keep the trailing slash and the
  // existing rankings with it.
  trailingSlash: true,

  // Two root layouts (app/(en) and app/(es)) leave no single layout to build
  // the 404 from, so unmatched URLs get app/global-not-found.tsx.
  experimental: {
    globalNotFound: true,
  },

  /**
   * Every article slug survived the migration unchanged. These four pages did
   * not, so they get permanent redirects rather than 404s, which would throw
   * away whatever authority they had accumulated.
   *
   * /newsletter/ and /track-record/ have no counterpart here. They redirect to
   * the nearest page that answers the same question — a reader who wanted the
   * track record wants to know when we were wrong.
   */
  /**
   * ACW://TERMINAL is a static app in public/terminal/ (its own HTML, CSS and
   * JS, outside the site's layout). The folder has an index.html, which
   * Next doesn't serve for a bare directory, so /terminal/ is mapped to it.
   */
  async rewrites() {
    return [{ source: '/terminal', destination: '/terminal/index.html' }];
  },

  async redirects() {
    return [
      // Both hostnames resolve to the same deployment, so without this every
      // page exists at two URLs. The canonical tag already points at the apex
      // and Google would consolidate them eventually, but a redirect settles it
      // at the edge instead of asking a crawler to work it out.
      //
      // Split in two so each redirect is a single hop. Matching the whole path
      // with `:path*` strips the trailing slash, which `trailingSlash` then has
      // to add back in a second redirect; `:path+` excludes the bare root, so
      // the slash can be written into the destination without producing `//`.
      {
        source: '/',
        has: [{ type: 'host', value: 'www.aicapitalwire.com' }],
        destination: 'https://aicapitalwire.com/',
        permanent: true,
      },
      {
        source: '/:path+',
        has: [{ type: 'host', value: 'www.aicapitalwire.com' }],
        destination: 'https://aicapitalwire.com/:path+/',
        permanent: true,
      },
      { source: '/about-us', destination: '/editorial-policy/', permanent: true },
      { source: '/privacy-policy', destination: '/privacy/', permanent: true },
      { source: '/track-record', destination: '/corrections/', permanent: true },
      { source: '/newsletter', destination: '/archive/', permanent: true },
      ...movidas.map(({ edicion, de, a }) => {
        const p = edicion === "es" ? "/es" : "";
        return { source: `${p}/${de}`, destination: `${p}/${a}/`, permanent: true };
      }),
    ];
  },
};

export default nextConfig;
