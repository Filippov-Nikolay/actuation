import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  async redirects() {
    // On this branch ESC ROOM is the entry point; /switch and /viewer stay reachable.
    return [{ source: "/", destination: "/esc", permanent: false }];
  },
};

export default nextConfig;
