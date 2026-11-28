import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  async redirects() {
    // On this branch VIOLET / 01 is the entry point; /switch and /viewer stay reachable.
    return [{ source: "/", destination: "/violet", permanent: false }];
  },
};

export default nextConfig;
