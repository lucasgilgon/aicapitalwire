import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The WordPress permalinks were /slug/, so keep the trailing slash and the
  // existing rankings with it.
  trailingSlash: true,

  /**
   * Every article slug survived the migration unchanged. These four pages did
   * not, so they get permanent redirects rather than 404s, which would throw
   * away whatever authority they had accumulated.
   *
   * /newsletter/ and /track-record/ have no counterpart here. They redirect to
   * the nearest page that answers the same question — a reader who wanted the
   * track record wants to know when we were wrong.
   */
  async redirects() {
    return [
      { source: '/about-us', destination: '/editorial-policy/', permanent: true },
      { source: '/privacy-policy', destination: '/privacy/', permanent: true },
      { source: '/track-record', destination: '/corrections/', permanent: true },
      { source: '/newsletter', destination: '/archive/', permanent: true },
    ];
  },
};

export default nextConfig;
