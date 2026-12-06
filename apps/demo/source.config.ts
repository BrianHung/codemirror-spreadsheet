import { mdxOptions } from "@brianhung/docs-ui/remark";
import { defineConfig, defineDocs } from "fumadocs-mdx/config";

export const docs = defineDocs({ dir: "content" });

export default defineConfig({ mdxOptions });
