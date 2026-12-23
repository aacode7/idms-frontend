import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Keep the dev-only Next.js badge off the sidebar.
  devIndicators: { position: "bottom-right" },
};
export default nextConfig;
