import { textResponse } from "@brianhung/docs-ui/markdown";
import { llmsTxt } from "@/lib/markdown";

export const dynamic = "force-static";
export const GET = () => textResponse(llmsTxt());
