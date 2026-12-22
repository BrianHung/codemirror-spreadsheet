import { expect, type Locator, type Page, test } from "@playwright/test";
import { cellEditor, demoGrid, editorText as value, formula, mode, readEditor, useDialect } from "./grid";

const active = (page: Page) => page.locator("#demo .sheet-grid");

async function caret(editor: Locator) {
  const { anchor, head } = await readEditor(editor, true);
  return { anchor, head };
}

async function seed(page: Page, text: string) {
  const sheet = demoGrid(page);
  await sheet.select("H8");
  await sheet.select("E4");
  await page.keyboard.press("Delete");
  if (text) {
    await page.keyboard.type(text);
    await page.keyboard.press("Tab");
    await expect(mode(page)).toHaveText("ready");
    await sheet.select("E4");
  }
  await expect.poll(() => value(formula(page))).toBe(text);
}

async function open(page: Page, trigger: string, dialect = "excel") {
  if (trigger === "double-click") await demoGrid(page).click("E4", { clickCount: 2 });
  else await page.keyboard.press(trigger);
  await expect(cellEditor(page)).toBeFocused();
  // A double-click can put the caret at the clicked character. Normalize that explicitly.
  if (dialect === "numbers") {
    // Numbers intentionally ignores End. Plain Right collapses a selection and reaches the end.
    for (let remaining = (await value(cellEditor(page))).length; remaining > 0; remaining--) await page.keyboard.press("ArrowRight");
  } else await page.keyboard.press("End");
}

async function mirrored(page: Page, text: string, at = "E4") {
  await expect.poll(() => value(cellEditor(page))).toBe(text);
  await expect.poll(() => value(formula(page))).toBe(text);
  await expect(active(page)).toHaveAttribute("data-active", at);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(mode(page)).toHaveText("ready");
  await page.getByRole("checkbox", { name: "Close brackets" }).uncheck();
});

test.afterEach(async ({ page }) => {
  expect(await page.pageErrors()).toEqual([]);
});

// Recorded editing rules live in parity.spec.ts. These tests cover the host's opening, focus,
// mirroring and storage, with representative contents rather than every combination of options.
for (const dialect of ["excel", "googleSheets", "numbers"]) {
  test(`${dialect} applies ready navigation and opening policy without changing stored contents`, async ({ page }) => {
    await useDialect(page, dialect);
    for (const [text, key, bar] of [
      ["", "Enter", false],
      ["=A1", "Shift+Enter", false],
      ["hello", "Enter", true],
      ["42", "Tab", false],
      ["=A1+1", "Shift+Tab", false],
    ] as const) {
      if (dialect === "numbers" && (bar || key.includes("Tab"))) continue;
      await seed(page, text);
      if (bar) await formula(page).focus();
      await page.keyboard.press(key);
      if (!text && dialect !== "numbers") {
        // No focus assertion between Enter, typing and the arrow.
        await page.keyboard.type("=");
        await page.keyboard.press("ArrowDown");
        await mirrored(page, dialect === "excel" ? "=E6" : "=E5", dialect === "excel" ? "E5" : "E4");
        await expect(mode(page)).toHaveText("point");
        await page.keyboard.press("Escape");
      } else if (dialect === "googleSheets" && key.includes("Enter")) {
        await expect(cellEditor(page)).toBeFocused();
        await expect(mode(page)).toHaveText("edit");
        await mirrored(page, text);
        await page.keyboard.press("Escape");
      } else {
        await expect(mode(page)).toHaveText("ready");
        const destination = { Enter: "E5", "Shift+Enter": "E3", Tab: "F4", "Shift+Tab": "D4" }[key];
        await expect(active(page)).toHaveAttribute("data-active", destination);
      }
      await demoGrid(page).select("H8");
      await demoGrid(page).select("E4");
      await expect.poll(() => value(formula(page))).toBe(text);
    }
  });

  test(`${dialect} opens stored contents for caret editing`, async ({ page }) => {
    await useDialect(page, dialect);
    for (const [text, trigger, editorName] of [
      ["hello", "double-click", "Cell"],
      ["42", "F2", "Cell"],
      ["=A1", "F2", "Cell"],
      ["=A1+1", "double-click", "Cell"],
      ["=SUM(A1)", "double-click", "Formula"],
    ] as const) {
      const opening = dialect === "numbers" ? "double-click" : trigger;
      await test.step(`${opening} ${JSON.stringify(text)} in ${editorName}`, async () => {
        await seed(page, text);
        await open(page, opening, dialect);
        const editor = page.getByRole("textbox", { name: editorName });
        await editor.focus();
        await page.keyboard.press("ArrowLeft");
        await expect.poll(() => caret(editor)).toEqual({ anchor: text.length - 1, head: text.length - 1 });
        await page.keyboard.press("ArrowRight");
        await expect.poll(() => caret(editor)).toEqual({ anchor: text.length, head: text.length });
        await page.keyboard.press("ArrowUp");
        await page.keyboard.press("ArrowDown");
        await mirrored(page, text);
        await expect(mode(page)).toHaveText("edit");
        await page.keyboard.press("Escape");
        await expect(mode(page)).toHaveText("ready");
      });
    }
  });
}

for (const dialect of ["excel", "googleSheets"]) {
  test(`${dialect} handles equals and an arrow immediately after opening an empty cell`, async ({ page }) => {
    await useDialect(page, dialect);
    for (const trigger of ["F2", "double-click", "double-click-unselected"]) {
      await seed(page, "");
      if (trigger === "double-click-unselected") await demoGrid(page).select("H8");
      // No focus assertion or animation frame between opening, typing and the arrow.
      if (trigger === "F2") await page.keyboard.press("F2");
      else await demoGrid(page).click("E4", { clickCount: 2, settle: false });
      await page.keyboard.type("=");
      await page.keyboard.press("ArrowDown");
      const editing = dialect === "excel" && trigger === "F2";
      await mirrored(page, editing ? "=" : "=E5");
      await expect(mode(page)).toHaveText(editing ? "edit" : "point");
      await expect(cellEditor(page)).toBeFocused();
      if (editing) {
        await page.keyboard.press("F2");
        await page.keyboard.press("ArrowDown");
        await mirrored(page, "=E5");
      }
      await page.keyboard.press("Escape");
      await expect.poll(() => value(formula(page))).toBe("");
    }
  });

  test(`${dialect} opens an empty cell in the recorded mode by key or mouse`, async ({ page }) => {
    await useDialect(page, dialect);
    // Excel's double-click on an empty cell lets the arrows commit; Sheets edits however it opens.
    const openings = { F2: "edit", "double-click": dialect === "excel" ? "enter" : "edit", Enter: dialect === "excel" ? null : "edit" };
    for (const [trigger, expected] of Object.entries(openings)) {
      if (!expected) continue;
      await seed(page, "");
      if (trigger === "double-click") await demoGrid(page).click("E4", { clickCount: 2 });
      else await page.keyboard.press(trigger);
      await expect(mode(page)).toHaveText(expected);
      await page.keyboard.press("ArrowLeft");
      await expect(active(page)).toHaveAttribute("data-active", expected === "edit" ? "E4" : "D4");
      await page.keyboard.press("Escape");
    }
  });

  test(`${dialect} continues keyboard pointing immediately after a mouse click`, async ({ page }) => {
    await useDialect(page, dialect);
    await seed(page, "");
    await page.keyboard.type("=");
    await page.keyboard.press("ArrowDown");
    await mirrored(page, "=E5");
    await demoGrid(page).hover("B3");
    await mirrored(page, "=E5");
    await demoGrid(page).click("B3", { settle: false });
    await page.keyboard.press("ArrowDown");
    await mirrored(page, "=B4");
  });

  test(`${dialect} saves edited contents or restores them when cancelled`, async ({ page }) => {
    await useDialect(page, dialect);
    for (const [key, editorName, destination] of [
      ["Enter", "Cell", "E5"],
      ["Shift+Enter", "Formula", "E3"],
      ["Tab", "Formula", "F4"],
      ["Shift+Tab", "Cell", "D4"],
      ["Escape", "Formula", "E4"],
    ] as const) {
      await seed(page, "=A1+1");
      await open(page, "F2");
      await page.getByRole("textbox", { name: editorName }).focus();
      await page.keyboard.type("+1");
      await mirrored(page, "=A1+1+1");
      await page.keyboard.press(key);
      await expect(mode(page)).toHaveText("ready");
      await expect(active(page)).toHaveAttribute("data-active", destination);
      await demoGrid(page).select("H8");
      await demoGrid(page).select("E4");
      await expect.poll(() => value(formula(page))).toBe(key === "Escape" ? "=A1+1" : "=A1+1+1");
    }
  });
}
