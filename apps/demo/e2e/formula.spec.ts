import { expect, type Page, test } from "@playwright/test";
import { cellEditor as inCell, demoGrid, formula, grid, mode, settledList, useDialect } from "./grid";

const completion = (page: Page, text: RegExp) => page.locator(`${settledList} li`, { hasText: text });

async function enter(page: Page, text: string) {
  await demoGrid(page).select("H5");
  await demoGrid(page).select("F2");
  await page.keyboard.type(text);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(mode(page)).toHaveText("ready");
  await page.getByRole("checkbox", { name: "Close brackets" }).uncheck();
});

for (const dialect of ["excel", "googleSheets"]) {
  test(`${dialect} distinguishes equals, plus and minus formula starts`, async ({ page }) => {
    await useDialect(page, dialect);
    for (const prefix of ["=", "+", "-"]) {
      await demoGrid(page).select("H5");
      await demoGrid(page).select("E4");
      await page.keyboard.type(prefix);
      await page.keyboard.press("ArrowDown");
      if (dialect === "googleSheets" && prefix === "-") {
        await expect(mode(page)).toHaveText("ready");
        await expect(page.locator("#demo .sheet-grid")).toHaveAttribute("data-active", "E5");
        await expect(demoGrid(page).cell("E4")).toHaveText("-");
        await demoGrid(page).select("E4");
        await page.keyboard.press("Delete");
      } else {
        await expect(inCell(page)).toHaveText(`${prefix}E5`);
        await expect(mode(page)).toHaveText("point");
        await page.keyboard.press("Escape");
      }
    }
  });

  test(`${dialect} starts pointing in the next cell after committing from either editor`, async ({ page }) => {
    await useDialect(page, dialect);
    for (const bar of [false, true]) {
      await enter(page, "1");
      if (bar) await formula(page).click();
      await page.keyboard.press("Enter");
      await expect(mode(page)).toHaveText("ready");
      await page.keyboard.type("=");
      await expect(mode(page)).toHaveText("enter");
      await page.keyboard.press("ArrowDown");
      await expect(inCell(page)).toHaveText("=F4");
      await expect(mode(page)).toHaveText("point");
      await page.keyboard.press("Escape");
    }
  });

  test(`${dialect} routes completion and commit keys according to the dialect`, async ({ page }) => {
    await useDialect(page, dialect);
    for (const [key, bar] of [
      ["Enter", false],
      ["Tab", true],
      ["Shift+Enter", true],
      ["Shift+Tab", false],
    ] as const) {
      await enter(page, "=");
      if (bar) await formula(page).click();
      await page.keyboard.type("SU");
      const list = page.locator(".cm-editor.cm-focused").locator(settledList);
      const selected = list.locator('li[aria-selected="true"] .cm-completionLabel');
      await expect(selected).toBeVisible();
      const first = await selected.textContent();
      await page.keyboard.press("ArrowDown");
      await expect(selected).not.toHaveText(first!);
      const name = await selected.textContent();
      await page.keyboard.press(key);
      if (key === "Shift+Tab" && dialect === "googleSheets") {
        await expect(selected).toHaveText(first!);
        await page.keyboard.press(key);
        await expect(selected).toHaveText(first!);
        await expect(formula(page)).toHaveText("=SU");
        await expect(page.locator("#demo .sheet-grid")).toHaveAttribute("data-active", "F2");
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
        continue;
      }
      if (key.startsWith("Shift+") && dialect === "excel") {
        await expect(mode(page)).toHaveText("ready");
        await expect(page.locator("#demo .sheet-grid")).toHaveAttribute("data-active", key === "Shift+Enter" ? "F1" : "E2");
        await demoGrid(page).select("F2");
        await expect(formula(page)).toHaveText("=SU");
        continue;
      }
      await expect(formula(page)).toHaveText(`=${name}(`);
      await expect(inCell(page)).toHaveText(`=${name}(`);
      await expect(mode(page)).not.toHaveText("ready");
      await expect(page.locator("#demo .sheet-grid")).toHaveAttribute("data-active", "F2");
      await page.keyboard.type("1)");
      await page.keyboard.press("Enter");
      await expect(mode(page)).toHaveText("ready");
      await expect(page.locator("#demo .sheet-grid")).toHaveAttribute("data-active", "F3");
    }
  });

  test(`${dialect} routes completion shortcuts before cancelling the cell`, async ({ page }) => {
    await useDialect(page, dialect);
    await enter(page, "=");
    if (dialect === "googleSheets") await formula(page).click();
    await page.keyboard.type("SU");
    const list = page.locator(".cm-editor.cm-focused").locator(settledList);
    await expect(list).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(mode(page)).not.toHaveText("ready");
    await expect(formula(page)).toHaveText("=SU");
    await expect(page.locator("#demo .sheet-grid")).toHaveAttribute("data-active", "F2");
    await page.keyboard.press("Control+Space");
    await expect(list).toBeVisible();
    const selected = list.locator('li[aria-selected="true"] .cm-completionLabel');
    const first = await selected.textContent();
    for (const [next, previous] of [
      ["ArrowDown", "ArrowUp"],
      ["PageDown", "PageUp"],
    ] as const) {
      await page.keyboard.press(next);
      await expect(selected).not.toHaveText(first!);
      await page.keyboard.press(previous);
      await expect(selected).toHaveText(first!);
    }
    await expect(dialect === "googleSheets" ? formula(page) : inCell(page)).toBeFocused();
    await expect(formula(page)).toHaveText("=SU");
    await expect(page.locator("#demo .sheet-grid")).toHaveAttribute("data-active", "F2");
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(mode(page)).toHaveText("ready");
  });

  test(`${dialect} shows descriptions beside an icon-free completion list`, async ({ page }) => {
    await useDialect(page, dialect);
    for (const dark of [false, true]) {
      await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), dark);
      await enter(page, "=SU");
      const list = page.locator(".cm-editor.cm-focused").locator(settledList);
      const info = list.locator(".cm-completionInfo");
      await expect(list.locator(".cm-completionIcon")).toHaveCount(0);
      await expect(list.locator('li[aria-selected="true"] .cm-completionLabel')).toBeVisible();
      const selected = list.locator('li[aria-selected="true"] .cm-completionLabel');
      const name = await selected.textContent();
      const highlight = await page.evaluate(() => {
        const probe = document.body.appendChild(document.createElement("span"));
        probe.style.background = "color-mix(in srgb, var(--focus) 25%, transparent)";
        const color = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return color;
      });
      await expect(list.locator('li[aria-selected="true"]')).toHaveCSS("background-color", highlight);
      await expect(info).toBeVisible();
      await expect(info).not.toBeEmpty();
      await expect
        .poll(() =>
          info.evaluate((element) => {
            const box = element.getBoundingClientRect();
            return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest(".cm-completionInfo") != null;
          }),
        )
        .toBe(true);
      const description = await info.textContent();
      await page.keyboard.press("ArrowDown");
      await expect(selected).not.toHaveText(name!);
      await expect(info).not.toHaveText(description!);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
    }
  });
}

test("the bracket toggle configures both editors, picked functions included", async ({ page }) => {
  await page.getByRole("checkbox", { name: "Close brackets" }).check();
  await enter(page, "=SUM");
  await expect(completion(page, /^SUM/).first()).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(inCell(page)).toHaveText("=SUM()");
  await formula(page).focus();
  await page.keyboard.press("Backspace");
  await expect(inCell(page)).toHaveText("=SUM");
  await page.keyboard.type("(");
  await inCell(page).focus();
  await demoGrid(page).click("B2");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(inCell(page)).toHaveText("=SUM(B2:B3)");
  await page.keyboard.type(")");
  await expect(inCell(page)).toHaveText("=SUM(B2:B3)");
  await page.keyboard.press("Enter");
  await expect(demoGrid(page).cell("F2")).toHaveText("460");
  await page.getByRole("checkbox", { name: "Close brackets" }).uncheck();
  await enter(page, "=SUM(");
  await expect(inCell(page)).toHaveText("=SUM(");
});

test("the hint marks the argument at the caret and selects one pressed, and lint marks what the dialect lacks", async ({ page }) => {
  await enter(page, "=SUM(");
  await expect(page.locator(".cm-signature-active-parameter:visible")).toHaveText("value1: number");
  await page.keyboard.type("A1,{B2:B3}");
  await expect(inCell(page).locator(".cm-lintRange-error")).toBeVisible();
  await page.locator(".cm-signature-parameter:visible").first().click();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("A1");
  await expect(inCell(page)).toBeFocused();
});

test("keys typed on the grid right after a click all go to the entry the first starts", async ({ page }) => {
  await demoGrid(page).select("H5");
  // No focus assertion or settling frame between clicking and typing.
  await demoGrid(page).click("E4", { settle: false });
  await page.keyboard.type("=SUM(");
  await expect(inCell(page)).toBeFocused();
  await expect(inCell(page)).toHaveText("=SUM(");
  await expect(formula(page)).toHaveText("=SUM(");
  await expect(page.locator("#demo .sheet-grid")).toHaveAttribute("data-active", "E4");
});

test("the grid shows the cell the arrow keys point at, and computes the formula they commit", async ({ page }) => {
  await enter(page, "=SUM(");
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowLeft");
  await expect(page.locator("#demo .sheet-grid")).toHaveAttribute("data-pointer", "B2");
  await page.keyboard.type(")");
  await page.keyboard.press("Enter");
  await expect(demoGrid(page).cell("F2")).toHaveText("120");
});

test("the cue shows where a reference can go, and a jump stops at the data", async ({ page }) => {
  const cue = inCell(page).locator(".cm-pointCue");
  await enter(page, "=1");
  await expect(cue).toHaveCount(0);
  await page.keyboard.type("+");
  await expect(cue).toBeVisible();
  await demoGrid(page).click("B2");
  await expect(cue).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+ArrowDown");
  await expect(formula(page)).toHaveText("=1+B6");
  // Sheets marks every place a reference can go, in edit mode and the formula bar too.
  await useDialect(page, "googleSheets");
  await enter(page, "=1\n");
  await demoGrid(page).click("F2", { clickCount: 2 });
  await page.keyboard.press("End");
  await page.keyboard.type("+");
  await expect(mode(page)).toHaveText("edit");
  await expect(cue).toBeVisible();
  await formula(page).click();
  await expect(formula(page).locator(".cm-pointCue")).toBeVisible();
});

test("Tab accepts a table name, which opens the list of its columns", async ({ page }) => {
  await useDialect(page, "googleSheets");
  await enter(page, "=SUM(Ord");
  await expect(completion(page, /^Orders/)).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(formula(page)).toHaveText("=SUM(Orders[");
  await expect(completion(page, /^Sales/)).toBeVisible();
});

test("the sheet is editable: type in a cell, and the cells that depend on it recalculate", async ({ page }) => {
  const { select, cell } = demoGrid(page);
  await expect(cell("F2")).toHaveText("774");
  await select("B2");
  await expect(formula(page)).toHaveText("120");
  await page.keyboard.type("20");
  await expect(mode(page)).toHaveText("enter");
  await expect(inCell(page)).toHaveText("20");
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

test("clearing the entire sheet removes inputs and calculated values", async ({ page }) => {
  const { select, cell } = demoGrid(page);
  await select("B2");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await expect(cell("F2")).toHaveText("");
  await select("F2");
  await expect(formula(page).locator(".cm-placeholder")).toBeVisible();
  await expect(cell("B2")).toHaveText("");
});

test("the exported HyperFormula page shows source without running the engine", async ({ page }) => {
  test.skip(!!process.env.PLAYWRIGHT_DEV);
  await page.goto("/examples/hyperformula/");
  await expect(page.locator("pre").filter({ hasText: "HyperFormula.buildFromArray" }).first()).toBeVisible();
  await expect(page.locator("#hyperformula-demo")).toHaveCount(0);
});

for (const engine of process.env.PLAYWRIGHT_DEV ? ["hyperformula", "ironcalc"] : ["ironcalc"]) {
  // A smoke test of the demo, not of the package.
  test(`demo smoke test: ${engine} computes what is entered, and pointing works on its grid`, async ({ page }) => {
    await page.goto(`/examples/${engine}/`);
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error" && message.text().includes("Invalid position")) errors.push(message.text());
    });
    const example = page.locator(`#${engine}-demo`);
    const { click, drag, cell } = grid(example, 6);
    await expect(cell("B5")).toHaveText("555");
    await expect(cell("E5")).toHaveText("205");

    await click("F2", { clickCount: 2 });
    await expect(example.getByRole("textbox", { name: "Cell" })).toBeFocused();
    await page.keyboard.type("=SUM");
    await expect(example.locator(`${settledList} li[aria-selected]`)).toHaveText(/^SUM\b/);
    await page.keyboard.press("Tab");
    await expect(example.getByRole("textbox", { name: "Formula" })).toHaveText("=SUM(");
    await click("B2", { clickCount: 2 });
    await drag("B2", "B4");
    await expect(example.getByRole("textbox", { name: "Formula" })).toHaveText("=SUM(B2:B4");
    await page.keyboard.type(")*2");
    await page.keyboard.press("Enter");
    await expect(cell("F2")).toHaveText("1110");
    await expect(formula(page)).toHaveText("");
    expect(errors).toEqual([]);
  });
}

test.describe("with an input method", () => {
  async function compose(page: Page, text: string) {
    // Only Chromium exposes an IME. Exercise the DOM event sequence elsewhere.
    if (page.context().browser()?.browserType().name() !== "chromium") {
      const target = page.locator(".cm-content:focus");
      await target.dispatchEvent("compositionstart", { data: "" });
      await target.dispatchEvent("compositionupdate", { data: text });
      await page.keyboard.insertText(text);
      await target.dispatchEvent("compositionend", { data: text });
      return;
    }
    const ime = await page.context().newCDPSession(page);
    for (let end = 1; end <= text.length; end++)
      await ime.send("Input.imeSetComposition", { text: text.slice(0, end), selectionStart: end, selectionEnd: end });
    await ime.send("Input.insertText", { text });
  }

  test("composing in the formula bar updates the in-cell editor", async ({ page }) => {
    await enter(page, "=SUM(");
    await formula(page).focus();
    await page.keyboard.press("End");
    await compose(page, "销售额");
    await expect(inCell(page)).toHaveText("=SUM(销售额");
    await expect(formula(page)).toBeFocused();
  });

  test("composed text ends pointing like typed text, and arrows point again after an operator", async ({ page }) => {
    await enter(page, "=SUM(");
    await page.keyboard.press("ArrowLeft");
    await expect(formula(page)).toHaveText("=SUM(E2");
    await compose(page, "売上");
    await expect(formula(page)).toHaveText("=SUM(E2売上");
    await expect(mode(page)).toHaveText("enter");
    await page.keyboard.type("+");
    await page.keyboard.press("ArrowLeft");
    await expect(formula(page)).toHaveText("=SUM(E2売上+E2");
    await expect(mode(page)).toHaveText("point");
  });
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("accepts text without keydown in both editors", async ({ page }) => {
    for (const [editor, text, expected] of [
      [formula(page), "茶", /茶/],
      [inCell(page), "水", /茶.*水|水.*茶/],
    ] as const) {
      await editor.tap();
      await expect(editor).toBeFocused();
      await page.keyboard.insertText(text);
      await expect(inCell(page)).toHaveText(expected);
      await expect(formula(page)).toHaveText((await inCell(page).textContent())!);
      await expect(editor).toHaveCSS("font-size", "16px");
    }
  });
});
