import { DocsFrame } from "@brianhung/docs-ui/components/docs-layout";

// The sidebar stays as the examples change under it.
export default function ExamplesLayout({ children }: { children: React.ReactNode }) {
  return <DocsFrame>{children}</DocsFrame>;
}
