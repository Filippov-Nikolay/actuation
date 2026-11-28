import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  async redirects() {
    // On this branch "Actuation point" is the entry point; /switch and /viewer stay reachable.
    return [{ source: "/", destination: "/actuation", permanent: false }];
  },
};

export default nextConfig;
