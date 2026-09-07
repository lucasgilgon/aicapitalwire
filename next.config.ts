import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The WordPress permalinks were /slug/, so keep the trailing slash and the
  // existing rankings with it.
  trailingSlash: true,
};

export default nextConfig;
