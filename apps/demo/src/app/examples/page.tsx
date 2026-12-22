import { LinkCards } from "@brianhung/docs-ui/components/link-cards";
import { MdxPage, pageMetadata } from "@brianhung/docs-ui/server";
import { site } from "@/lib/site";
import { EXAMPLES } from "@/lib/source";
import * as mdx from "../../../content/examples/index.mdx?collection=docs";

const { title, description } = mdx.frontmatter;

export const metadata = pageMetadata(site, { path: "/examples/", heading: title, description });

const ExampleCards = ({ group }: { group: string }) => <LinkCards cards={EXAMPLES.find((g) => g.label === group)?.links ?? []} />;

export default function Examples() {
  return <MdxPage mdx={mdx} title={title} description={description} md="/examples.md" components={{ ExampleCards }} />;
}
