import { sitemapXml, textResponse } from "@brianhung/docs-ui/markdown";
import { PATHS } from "@/lib/markdown";
import { site } from "@/lib/site";

export const dynamic = "force-static";
export const GET = () => textResponse(sitemapXml(site.url, PATHS), "application/xml");
