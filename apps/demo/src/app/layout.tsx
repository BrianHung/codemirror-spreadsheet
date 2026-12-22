import { DocsRoot } from "@brianhung/docs-ui/server";
import { site } from "@/lib/site";
import "./globals.css";

export { viewport } from "@brianhung/docs-ui/server";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <DocsRoot site={site} after={<div id="portal" />}>
      {children}
    </DocsRoot>
  );
}
