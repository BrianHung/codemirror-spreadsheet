import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { build } from "esbuild";

const fixture = (file: string) => fileURLToPath(new URL(file, import.meta.url));

const bar = (page: Page) => page.locator("#formula-bar .cm-content");
const cell = (page: Page) => page.locator("#cell .cm-content");
declare global {
  interface Window {
    startEntry(typed?: string): void;
    cells(): Record<string, string>;
  }
}

const startEntry = (page: Page, typed?: string) => page.evaluate((typed) => window.startEntry(typed), typed);
const stored = (page: Page) => page.evaluate(() => window.cells());

// The fixture is not part of the site: it is bundled here and served in place of the site's pages.
const script = build({ entryPoints: [fixture("in-cell.ts")], bundle: true, format: "esm", write: false }).then(
  (result) => result.outputFiles[0]!.text,
);

test.beforeEach(async ({ page }) => {
  await page.route("**/e2e/in-cell.html", (route) => route.fulfill({ path: fixture("in-cell.html") }));
  await page.route("**/e2e/in-cell.js", async (route) => route.fulfill({ contentType: "text/javascript", body: await script }));
  await page.goto("/e2e/in-cell.html");
  await expect(bar(page)).toHaveText("=1");
});

test("the formula bar and the cell show one entry, typed in either", async ({ page }) => {
  await bar(page).click();
  await page.keyboard.press("End");
  await page.keyboard.type("+SU");
  await expect(page.locator(".cm-tooltip-autocomplete")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("2");
  await expect(cell(page)).toHaveText("=1+2");
  await expect(bar(page)).toBeFocused();
  await page.keyboard.press("Enter");
  expect(await stored(page)).toEqual({ "0,0": "=1+2" });
  await expect(cell(page)).toHaveText("");
  await page.keyboard.type("=SUM(");
  await expect(page.locator("#formula-bar .cm-spreadsheet-hint")).toBeVisible();
});

test("undo stops at the cell's own text, and redo at the last edit, from either view", async ({ page }) => {
  await startEntry(page, "9");
  await page.keyboard.press("Enter");
  await startEntry(page, "=a");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ControlOrMeta+z");
  await expect(bar(page)).toHaveText("");
  await page.keyboard.type("=0");
  await page.keyboard.press("ControlOrMeta+z");
  for (let i = 0; i < 2; i++) await page.keyboard.press(process.platform === "darwin" ? "Meta+Shift+z" : "Control+y");
  await expect(cell(page)).toHaveText("=0");
  await expect(bar(page)).toHaveText("=0");
});

test("undo in the cell puts the caret back where the cell's edit was", async ({ page }) => {
  await startEntry(page);
  await page.keyboard.type("+22");
  for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowLeft");
  await page.keyboard.type("9");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.type("8");
  await expect(cell(page)).toHaveText("=1+822");
});

test("the cell points at another sheet while the formula bar follows", async ({ page }) => {
  await startEntry(page, "=1+");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Control+PageDown");
  await page.keyboard.press("ArrowRight");
  await expect(bar(page)).toHaveText("=1+Sheet2!B2");
  await expect(cell(page)).toBeFocused();
  await page.keyboard.press("Enter");
  expect(await stored(page)).toEqual({ "0,0": "=1+Sheet2!B2" });
});
