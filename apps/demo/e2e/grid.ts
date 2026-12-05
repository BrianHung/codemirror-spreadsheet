import { expect, type Locator } from "@playwright/test";
import { HEADER_HEIGHT, MARKER_WIDTH, ROW_HEIGHT } from "../src/grid-metrics";

export function grid(sheet: Locator, columns: number) {
  const canvas = sheet.getByTestId("data-grid-canvas");
  const parse = (name: string) => {
    const [, letter, digits] = /^([A-Z]?)(\d*)$/.exec(name)!;
    return { column: letter ? letter.charCodeAt(0) - 65 : -1, row: digits ? Number(digits) - 1 : -1 };
  };
  async function at(name: string) {
    await canvas.scrollIntoViewIfNeeded();
    const box = (await canvas.boundingBox())!;
    const { column, row } = parse(name);
    const width = (box.width - MARKER_WIDTH) / columns;
    return {
      x: box.x + (column < 0 ? MARKER_WIDTH / 2 : MARKER_WIDTH + width * (column + 0.5)),
      y: box.y + (row < 0 ? HEADER_HEIGHT / 2 : HEADER_HEIGHT + ROW_HEIGHT * (row + 0.5)),
    };
  }
  async function click(name: string, options: { shift?: boolean } = {}) {
    const { x, y } = await at(name);
    const { keyboard, mouse } = canvas.page();
    if (options.shift) await keyboard.down("Shift");
    await mouse.click(x, y);
    if (options.shift) await keyboard.up("Shift");
  }
  const cell = (name: string) => {
    const { column, row } = parse(name);
    return canvas.getByTestId(`glide-cell-${column + 1}-${row}`);
  };
  return {
    click,
    cell,
    async select(name: string) {
      await click(name);
      await expect(cell(name)).toBeFocused();
    },
    async drag(from: string, to: string) {
      const { mouse } = canvas.page();
      const a = await at(from);
      const b = await at(to);
      await mouse.move(a.x, a.y);
      await mouse.down();
      await mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2);
      await mouse.move(b.x, b.y);
      await mouse.up();
    },
  };
}
