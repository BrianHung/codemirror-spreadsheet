import { fileURLToPath } from "node:url";
import { docsConfig } from "@brianhung/docs-ui/next";
import { createMDX } from "fumadocs-mdx/next";

const source = (name: string) => fileURLToPath(new URL(`../../packages/${name}/src/index.ts`, import.meta.url));

export default createMDX()(
  docsConfig(import.meta.url, {
    output: process.env.NODE_ENV === "development" ? undefined : "export",
    webpack(config, { dev, webpack }) {
      // Only the local example may load the GPL engine or its language packs.
      if (!dev)
        config.plugins.push(
          new webpack.NormalModuleReplacementPlugin(/^hyperformula(?:\/|$)/, () => {
            throw new Error("HyperFormula is only available in development");
          }),
        );
      // The packages from source, so the site shows a change without a build
      config.resolve.alias = {
        ...config.resolve.alias,
        "codemirror-spreadsheet$": source("codemirror-spreadsheet"),
        "lezer-spreadsheet$": source("lezer-spreadsheet"),
      };
      // The grammar imports its generated `parser.terms.ts` as `.js`
      config.resolve.extensionAlias = { ".js": [".ts", ".js"] };
      return config;
    },
  }),
);
