import { DocsPage, docsMetadata } from "@/lib/page";
import * as mdx from "../../../content/examples/index.mdx?collection=docs";

export const metadata = docsMetadata(mdx, "/examples/");

export default function Examples() {
  return <DocsPage mdx={mdx} md="/examples.md" />;
}
