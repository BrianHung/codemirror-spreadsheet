import { MdxPage, pageMetadata } from "@brianhung/docs-ui/server";
import { site } from "@/lib/site";
import * as mdx from "../../../content/examples/index.mdx?collection=docs";

const { title, description } = mdx.frontmatter;

export const metadata = pageMetadata(site, { path: "/examples/", heading: title, description });

export default function Examples() {
  return <MdxPage mdx={mdx} title={title} description={description} md="/examples.md" column />;
}
