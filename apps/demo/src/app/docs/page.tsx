import { MdxPage, pageMetadata } from "@brianhung/docs-ui/server";
import { PACKAGES, referenceOf } from "@/docs/reference";
import { site } from "@/lib/site";

const meta = { path: "/docs/", heading: "Reference", description: "The exports of each package and their options." };

export const metadata = pageMetadata(site, meta);

const toc = PACKAGES.flatMap((pkg) => [
  { title: pkg, url: `#${pkg}`, depth: 2 },
  ...[...referenceOf(pkg).matchAll(/<h3 id="([^"]*)">(.*?)<\/h3>/g)].map(([, id, title]) => ({ title, url: `#${id}`, depth: 3 })),
]);

function Reference() {
  return (
    <>
      {PACKAGES.map((pkg) => (
        <section key={pkg} className="reference">
          <h2 id={pkg}>{pkg}</h2>
          {/* biome-ignore lint/security/noDangerouslySetInnerHtml: built at build time from the packages' own doc comments */}
          <div dangerouslySetInnerHTML={{ __html: referenceOf(pkg) }} />
        </section>
      ))}
    </>
  );
}

export default function Docs() {
  return <MdxPage mdx={{ default: Reference, toc }} title={meta.heading} description={meta.description} md="" />;
}
