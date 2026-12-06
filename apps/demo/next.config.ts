import { fileURLToPath } from "node:url";
import { docsConfig } from "@brianhung/docs-ui/next";
import { createMDX } from "fumadocs-mdx/next";

const source = (name: string) => fileURLToPath(new URL(`../../packages/${name}/src/index.ts`, import.meta.url));

export default createMDX()(
  docsConfig(import.meta.url, {
    webpack(config) {
      // The packages from source, so the site shows a change without a build
      config.resolve.alias = {
        ...config.resolve.alias,
        "codemirror-spreadsheet$": source("codemirror-spreadsheet"),
        "lezer-spreadsheet$": source("lezer-spreadsheet"),
      };
      return config;
    },
  }),
);
