import { expect, type Locator, type Page } from "@playwright/test";
import { HEADER_HEIGHT, MARKER_WIDTH, ROW_HEIGHT } from "../src/grid-metrics";

// The completion list once its sources have answered. While they are asked again, it is disabled
// and takes no key.
export const settledList = ".cm-tooltip-autocomplete:not(.cm-tooltip-autocomplete-disabled)";

export const formula = (page: Page) => page.getByRole("textbox", { name: "Formula" });

export const cellEditor = (page: Page) => page.getByRole("textbox", { name: "Cell" });
export const mode = (page: Page) => page.locator("#mode");

// Read public DOM text and UTF-16 selection offsets, including line breaks.
export function readEditor(editor: Locator, caret = false) {
  return editor.evaluate((content, caret) => {
    const lines = Array.from(content.querySelectorAll(".cm-line"));
    const text = lines.map((line) => (line.querySelector(".cm-placeholder") ? "" : (line.textContent ?? "")));
    const offset = (node: Node | null, at: number) => {
      const line = lines.findIndex((line) => line.contains(node));
      if (line < 0) return null;
      const range = document.createRange();
      range.selectNodeContents(lines[line]!);
      range.setEnd(node!, at);
      return text.slice(0, line).reduce((sum, line) => sum + line.length + 1, range.toString().length);
    };
    const selection = caret && getSelection();
    return {
      text: text.join("\n"),
      anchor: selection ? offset(selection.anchorNode, selection.anchorOffset) : null,
      head: selection ? offset(selection.focusNode, selection.focusOffset) : null,
    };
  }, caret);
}

export const editorText = async (editor: Locator) => (await readEditor(editor)).text;

export const demoGrid = (page: Page) => grid(page.locator("#demo"), 8);

export async function useDialect(page: Page, name: string) {
  await page.locator("#dialect").selectOption(name);
  await expect(page.locator("#demo")).toHaveAttribute("data-dialect", name);
}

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
  async function click(
    name: string,
    { modifier, clickCount, settle = true }: { modifier?: "Shift" | "ControlOrMeta"; clickCount?: number; settle?: boolean } = {},
  ) {
    const { x, y } = await at(name);
    const { keyboard, mouse } = canvas.page();
    if (modifier) await keyboard.down(modifier);
    await mouse.click(x, y, { clickCount });
    if (modifier) await keyboard.up(modifier);
    // The grid takes the focus a frame after a click, which would steal it from an entry started sooner.
    if (settle) await canvas.page().evaluate(() => new Promise(requestAnimationFrame));
  }
  const cell = (name: string) => {
    const { column, row } = parse(name);
    return canvas.getByTestId(`glide-cell-${column + 1}-${row}`);
  };
  return {
    click,
    cell,
    async hover(name: string) {
      const { x, y } = await at(name);
      await canvas.page().mouse.move(x, y);
    },
    async select(name: string) {
      await canvas.scrollIntoViewIfNeeded();
      // Back to A1 in view, where an entry before may have scrolled from.
      await sheet.locator(".dvn-scroller").evaluate((scroller) => scroller.scrollTo(0, 0));
      await expect(sheet.locator(".sheet-grid")).toHaveAttribute("data-first-row", "0");
      await expect(sheet.locator(".sheet-grid")).toHaveAttribute("data-row-offset", "0");
      // Wait for Glide's viewport update, then its canvas paint.
      await canvas.page().evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await click(name);
      await expect(sheet.locator(".sheet-grid")).toHaveAttribute("data-active", name);
      // Glide can focus the canvas while its debounced accessibility tree catches up.
      await expect.poll(() => canvas.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    },
    async drag(from: string, to: string) {
      const { mouse } = canvas.page();
      const a = await at(from);
      const b = await at(to);
      await mouse.move(a.x, a.y);
      await mouse.down();
      await mouse.move(b.x, b.y, { steps: 4 });
      await mouse.up();
    },
  };
}
