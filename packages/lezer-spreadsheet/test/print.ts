import type { Tree } from "@lezer/common";

export function printTree(tree: Tree): string {
  const cursor = tree.cursor();
  const walk = (): string => {
    const name = cursor.type.isError ? "⚠" : cursor.name;
    const show = cursor.type.isError || /^\w+$/.test(name);
    const children: string[] = [];
    if (cursor.firstChild()) {
      do {
        const child = walk();
        if (child) children.push(child);
      } while (cursor.nextSibling());
      cursor.parent();
    }
    if (!show) return children.join(",");
    return children.length ? `${name}(${children.join(",")})` : name;
  };
  return walk();
}
