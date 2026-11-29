import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  async redirects() {
    // The page used to live at /mechanism; keep old links working.
    return [{ source: "/mechanism", destination: "/", permanent: false }];
  },
};

export default nextConfig;
