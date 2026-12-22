import { docs } from "collections/server";
import { loader } from "fumadocs-core/source";

/** The home page at `/` and each example at `/examples/<id>/`, in `content/examples/meta.json`'s order. */
export const source = loader({ baseUrl: "/", source: docs.toFumadocsSource() });

export type Example = { id: string; title: string; href: string; description: string };

const folder = source.getPageTree().children.find((node) => node.type === "folder");

/** The examples by kind, the separators of `meta.json`: the sidebar's groups, and the index's. */
export const EXAMPLES = (folder?.type === "folder" ? folder.children : []).reduce<{ label: string; links: Example[] }[]>((groups, node) => {
  if (node.type === "separator") groups.push({ label: String(node.name), links: [] });
  else if (node.type === "page") {
    const id = node.url.split("/").at(-1)!;
    groups.at(-1)!.links.push({ id, title: String(node.name), href: `/examples/${id}/`, description: String(node.description ?? "") });
  }
  return groups;
}, []);
