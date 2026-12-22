import { robotsTxt, textResponse } from "@brianhung/docs-ui/markdown";
import { site } from "@/lib/site";

export const dynamic = "force-static";
export const GET = () => textResponse(robotsTxt(site.url));
