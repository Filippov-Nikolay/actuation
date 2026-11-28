import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  async redirects() {
    // The landing is the entry point; the bare model viewer lives at /viewer.
    return [{ source: "/", destination: "/switch", permanent: false }];
  },
};

export default nextConfig;
