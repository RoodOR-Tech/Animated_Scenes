import type { NextConfig } from "next";

// BASE_PATH lets the static export live in a sub-folder (e.g. GitHub Pages).
// `npm run dev` / `npm run build && npm start` work with no env set.
const basePath = process.env.BASE_PATH || undefined;

const nextConfig: NextConfig = {
  output: process.env.STATIC_EXPORT ? "export" : undefined,
  basePath,
  reactStrictMode: true,
  images: { unoptimized: true },
  env: { NEXT_PUBLIC_BASE_PATH: basePath ?? "" },
};

export default nextConfig;
