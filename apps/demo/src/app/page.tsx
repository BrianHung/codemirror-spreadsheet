import { JsonLd, MdxPage, pageMetadata, softwareLd } from "@brianhung/docs-ui/server";
import { PACKAGE, REPO, site } from "@/lib/site";
import * as mdx from "../../content/index.mdx?collection=docs";

const { title, description } = mdx.frontmatter;

export const metadata = pageMetadata(site, {
  path: "/",
  heading: title,
  title: `${site.name} · A formula editor for spreadsheets`,
  description,
});

const software = {
  package: PACKAGE,
  repo: REPO,
  language: "TypeScript",
  platform: "CodeMirror",
  license: "https://opensource.org/licenses/MIT",
  author: { name: "Brian Hung", url: "https://www.brianhung.me/" },
};

export default function Home() {
  return (
    <MdxPage mdx={mdx} title={title} description={description} md="/docs.md" column>
      <JsonLd data={softwareLd(site, { path: "/", heading: site.name, description }, software)} />
    </MdxPage>
  );
}
