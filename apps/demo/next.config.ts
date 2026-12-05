import { fileURLToPath } from "node:url";
import { createMDX } from "fumadocs-mdx/next";
import type { NextConfig } from "next";

const source = (name: string) => fileURLToPath(new URL(`../../packages/${name}/src/index.ts`, import.meta.url));

const config: NextConfig = {
  output: "export",
  trailingSlash: true,
  // The sheets mount once, as the editor and the grid each own their DOM
  reactStrictMode: false,
  images: { unoptimized: true },
  transpilePackages: ["@brianhung/docs-ui"],
  experimental: { externalDir: true },
  webpack(config) {
    // The packages from source, so the site shows a change without a build
    config.resolve.alias = {
      ...config.resolve.alias,
      "codemirror-spreadsheet$": source("codemirror-spreadsheet"),
      "lezer-spreadsheet$": source("lezer-spreadsheet"),
    };
    return config;
  },
};

export default createMDX()(config);
