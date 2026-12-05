import { JsonLd, softwareLd } from "@brianhung/docs-ui/server";
import { DocsPage, docsMetadata } from "@/lib/page";
import { PACKAGE, REPO, site } from "@/lib/site";
import * as mdx from "../../content/index.mdx?collection=docs";

export const metadata = docsMetadata(mdx, "/", `${site.name} · A formula editor for spreadsheets`);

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
    <DocsPage mdx={mdx} md="/docs.md">
      <JsonLd data={softwareLd(site, { path: "/", heading: site.name, description: mdx.frontmatter.description }, software)} />
    </DocsPage>
  );
}
