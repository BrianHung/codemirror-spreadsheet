import { expect, type Page, test } from "@playwright/test";
import { grid } from "./grid";

const formula = (page: Page) => page.getByRole("textbox", { name: "Formula" });
const mode = (page: Page) => page.locator("#mode");
const completion = (page: Page, text: RegExp) => page.locator(".cm-tooltip-autocomplete li", { hasText: text });

const sheet = (page: Page) => grid(page.locator("#demo"), 8);

async function enter(page: Page, text: string) {
  await sheet(page).select("H5");
  await sheet(page).select("F2");
  await page.keyboard.type(text);
}

async function usePreset(page: Page, name: string) {
  await page.locator("#preset").selectOption(name);
  await expect(page.locator("#demo")).toHaveAttribute("data-preset", name);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(mode(page)).toHaveText("ready");
});

test("typing a function name completes it and shows its arguments", async ({ page }) => {
  await enter(page, "=SU");
  await expect(completion(page, /^SUM\b/).first()).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await expect(formula(page)).toHaveText("=SU");
  await page.keyboard.press("Enter");
  await expect(formula(page)).toHaveText("=SUM(");
  await expect(page.locator(".cm-tooltip").filter({ hasText: "value1" })).toBeVisible();
  await expect(page.locator(".cm-spreadsheet-hint-active")).toHaveText("value1");
  await expect(mode(page)).toHaveText("enter");
});

test("Enter after a cell commits the cell, and does not complete it into a function", async ({ page }) => {
  await enter(page, "=DA3");
  await page.keyboard.press("Enter");
  await expect(mode(page)).toHaveText("ready");
  await sheet(page).select("F2");
  await expect(formula(page)).toHaveText("=DA3");
});

test("a press on a parameter of the hint selects its argument", async ({ page }) => {
  await enter(page, "=SUM(A1,B2");
  await page.locator(".cm-spreadsheet-hint-param").first().click();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("A1");
  await expect(formula(page)).toBeFocused();
});

test("a click and a Ctrl+click write references, and a drag is one step to undo", async ({ page }) => {
  await enter(page, "=SUM(");
  await sheet(page).click("B2");
  await page.keyboard.down("ControlOrMeta");
  await sheet(page).click("C3");
  await page.keyboard.up("ControlOrMeta");
  await expect(formula(page)).toHaveText("=SUM(B2,C3");
  await page.waitForTimeout(600);
  await sheet(page).drag("C3", "D5");
  await expect(formula(page)).toHaveText("=SUM(B2,C3:D5");
  await expect(formula(page)).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(formula(page)).toHaveText("=SUM(B2,C3");
});

test("the grid shows the cell the arrow keys point at, and computes the formula they commit", async ({ page }) => {
  await enter(page, "=SUM(");
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowLeft");
  await expect(page.locator("#demo .sheet-grid")).toHaveAttribute("data-pointer", "B2");
  await page.keyboard.type(")");
  await page.keyboard.press("Enter");
  await expect(sheet(page).cell("F2")).toHaveText("120");
});

test("Escape closes the list first, then restores the cell's content", async ({ page }) => {
  await enter(page, "=1+S");
  await expect(completion(page, /^SUM\(/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(mode(page)).toHaveText("enter");
  await page.keyboard.press("Escape");
  await expect(mode(page)).toHaveText("ready");
  await expect(formula(page)).toHaveText("=SUM(B2:B6)*(1+TaxRate)");
});

test("header clicks point at whole columns and rows, and Ctrl+Space widens the pointer to its column", async ({ page }) => {
  await enter(page, "=SUM(");
  await sheet(page).click("B");
  await expect(formula(page)).toHaveText("=SUM(B:B");
  await sheet(page).click("D", { shift: true });
  await expect(formula(page)).toHaveText("=SUM(B:D");
  await page.keyboard.type(",");
  await sheet(page).click("3");
  await expect(formula(page)).toHaveText("=SUM(B:D,3:3");
  await page.keyboard.type(",");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Control+Space");
  await expect(formula(page)).toHaveText("=SUM(B:D,3:3,E:E");
});

test("the cue shows where a reference can go, and a jump stops at the data", async ({ page }) => {
  const cue = page.locator(".cm-spreadsheet-point-cue");
  await enter(page, "=1");
  await expect(cue).toHaveCount(0);
  await page.keyboard.type("+");
  await expect(cue).toBeVisible();
  await sheet(page).click("B2");
  await expect(cue).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+ArrowDown");
  await expect(formula(page)).toHaveText("=1+B6");
});

test("Tab accepts a table name, which opens the list of its columns", async ({ page }) => {
  await enter(page, "=SUM(Ord");
  await expect(completion(page, /^Orders/)).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(formula(page)).toHaveText("=SUM(Orders[");
  await expect(completion(page, /^Sales/)).toBeVisible();
});

test("the sheet is editable: type in a cell, and the cells that depend on it recalculate", async ({ page }) => {
  const { select, cell } = sheet(page);
  await expect(cell("F2")).toHaveText("774");
  await select("B2");
  await expect(formula(page)).toHaveText("120");
  await page.keyboard.type("20");
  await expect(mode(page)).toHaveText("enter");
  await expect(cell("B2")).toHaveText("20");
  await page.keyboard.press("Enter");
  await expect(mode(page)).toHaveText("ready");
  await expect(cell("F2")).toHaveText("654");

  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("F2");
  await expect(mode(page)).toHaveText("edit");
  await page.keyboard.type("0");
  await page.keyboard.press("Enter");
  await expect(cell("B2")).toHaveText("200");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Delete");
  await expect(cell("B2")).toHaveText("");
  await expect(cell("F2")).toHaveText("630");
});

test("a click away from an entry that cannot take a reference commits it", async ({ page }) => {
  const { select, click, cell } = sheet(page);
  await select("E4");
  await page.keyboard.type("=B4*2");
  await click("E5");
  await expect(mode(page)).toHaveText("ready");
  await expect(cell("E4")).toHaveText("190");
  await page.keyboard.type("7");
  await page.keyboard.press("Enter");
  await expect(cell("E5")).toHaveText("7");
});

for (const engine of ["hyperformula", "ironcalc"]) {
  test(`examples: ${engine} computes what is entered, and pointing works on its grid`, async ({ page }) => {
    await page.goto("/examples/");
    const example = page.locator(`#${engine}-demo`);
    const { click, drag, cell } = grid(example, 6);
    await expect(cell("B5")).toHaveText("555");
    await expect(cell("E5")).toHaveText("205");

    await click("F2");
    await expect(example.getByRole("textbox", { name: "Formula" })).toBeFocused();
    await page.keyboard.type("=SU");
    await expect(example.locator(".cm-tooltip-autocomplete li", { hasText: /^SUM\b/ }).first()).toBeVisible();
    await page.keyboard.press("Enter");
    await drag("B2", "B4");
    await expect(example.getByRole("textbox", { name: "Formula" })).toHaveText("=SUM(B2:B4");
    await page.keyboard.type(")*2");
    await page.keyboard.press("Enter");
    await expect(cell("F2")).toHaveText("1110");
  });
}

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });
  test("a tap in the text is a click: where a reference can go, the arrow keys still point", async ({ page }) => {
    await usePreset(page, "googleSheets");
    await enter(page, "=SUM()");
    const { x, y } = await formula(page).evaluate((content) => {
      const text = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
      let node = text.nextNode();
      while (node && !node.textContent!.includes(")")) node = text.nextNode();
      const range = document.createRange();
      const at = node!.textContent!.indexOf(")");
      range.setStart(node!, at);
      range.setEnd(node!, at + 1);
      const rect = range.getBoundingClientRect();
      return { x: rect.left + 1, y: rect.top + rect.height / 2 };
    });
    const touch = await page.context().newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await page.waitForTimeout(150);
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(mode(page)).toHaveText("enter");
    await page.keyboard.press("ArrowLeft");
    await expect(formula(page)).toHaveText(/=SUM\([A-Z]+\d+\)/);
  });
});
