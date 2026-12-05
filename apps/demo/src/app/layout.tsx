import { SiteProvider, SiteShell, themeScript } from "@brianhung/docs-ui";
import type { Viewport } from "next";
import { Providers } from "@/components/providers";
import { site } from "@/lib/site";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: the site's own script */}
        <script dangerouslySetInnerHTML={{ __html: themeScript(site.themeKey) }} />
      </head>
      <body>
        <Providers>
          <SiteProvider site={site}>
            <SiteShell>{children}</SiteShell>
          </SiteProvider>
        </Providers>
        <div id="portal" />
      </body>
    </html>
  );
}
