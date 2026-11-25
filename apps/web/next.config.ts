import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The domain package ships TypeScript source; Next compiles it.
  transpilePackages: ["@planner/domain"],
};

export default nextConfig;
