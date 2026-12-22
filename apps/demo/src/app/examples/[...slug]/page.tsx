import { articleLd, JsonLd, MdxPage, pageMetadata } from "@brianhung/docs-ui/server";
import { notFound } from "next/navigation";
import { type ComponentType, Fragment, type ReactNode } from "react";
import { REPO, site } from "@/lib/site";
import { source } from "@/lib/source";

type Props = { params: Promise<{ slug: string[] }> };

async function example({ params }: Props) {
  const page = source.getPage(["examples", ...(await params).slug]);
  if (!page) notFound();
  return { page, meta: { path: `${page.url}/`, heading: page.data.title, description: page.data.description ?? "" } };
}

/** `/examples/<id>/`, beside the examples' sidebar: one route, each page loading its own MDX and demos. */
export default async function Example(props: Props) {
  const { page, meta } = await example(props);
  const { body, toc, _exports } = await page.data.load();
  // A page whose demos share a provider exports it from its MDX: `export { Provider as Wrapper } from "../demo"`
  const Wrapper = (_exports.Wrapper as ComponentType<{ children: ReactNode }> | undefined) ?? Fragment;
  return (
    <Wrapper>
      <MdxPage mdx={{ default: body, toc }} title={meta.heading} description={meta.description} md={`${page.url}.md`}>
        <JsonLd data={articleLd(site, meta, REPO)} />
      </MdxPage>
    </Wrapper>
  );
}

export const generateMetadata = async (props: Props) => pageMetadata(site, (await example(props)).meta);

export const dynamicParams = false;
export const generateStaticParams = () =>
  source
    .getPages()
    .filter((page) => page.slugs[0] === "examples" && page.slugs.length > 1)
    .map((page) => ({ slug: page.slugs.slice(1) }));
