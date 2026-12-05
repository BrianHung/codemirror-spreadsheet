import { expect, type Page, test } from "@playwright/test";
import { cases, keys, type Recorded } from "./parity/cases";
import excel from "./parity/excel.json" with { type: "json" };
import googleSheets from "./parity/googleSheets.json" with { type: "json" };
import { grid } from "./grid";

const recordings: Record<string, Record<string, Recorded>> = { excel, googleSheets };

// Where a preset knowingly does something else, and why. Each case here must still differ from its recording.
const unclosed = "Excel on the web stores an unclosed formula and flags it; the demo closes it.";
const differences: Record<string, Record<string, string>> = {
  excel: {
    "Enter closes a string and calls": unclosed,
    "Enter closes nested parentheses": unclosed,
    "F4 in edit mode on the first of two": "Excel on the web selects the reference F4 changed; the demo keeps the caret.",
    "Tab, Tab, Enter returns to the first column": "Excel on the web goes down from the last cell; the demo returns to the first column.",
    "after a space after an operand":
      "Excel on the web points after a space that follows a number, writing an intersection of a number; the demo points after a space only when it follows a reference.",
  },
  googleSheets: {
    "Enter after an operator": "Google Sheets refuses a formula that does not parse; the demo's host stores it.",
    "an operator typed after F2": "Google Sheets points from the reference F2 was on; the demo points from the formula's cell.",
  },
};

const pressed = new Set<string>(keys);
const endsInName = /^=([^"]*[(,+\-*/&])?[A-Z]+$/;

function observe(page: Page) {
  return page.evaluate(() => {
    const active = document.activeElement;
    const content = active?.closest(".cm-content");
    const selection = getSelection();
    if (content && selection) {
      const lines = Array.from(content.querySelectorAll(".cm-line"));
      const offset = (node: Node | null, at: number) => {
        const line = lines.findIndex((line) => line.contains(node));
        if (line < 0) return null;
        const range = document.createRange();
        range.selectNodeContents(lines[line]!);
        range.setEnd(node!, at);
        return lines.slice(0, line).reduce((sum, line) => sum + (line.textContent?.length ?? 0) + 1, range.toString().length);
      };
      return {
        text: lines.map((line) => line.textContent).join("\n"),
        anchor: offset(selection.anchorNode, selection.anchorOffset),
        head: offset(selection.focusNode, selection.focusOffset),
      };
    }
    const [, column, row] = /^glide-cell-(\d+)-(\d+)$/.exec(active?.getAttribute("data-testid") ?? "") ?? [];
    return { cell: column ? String.fromCharCode(64 + Number(column)) + (Number(row) + 1) : null };
  });
}

const stored = (page: Page) =>
  page
    .getByRole("textbox", { name: "Formula" })
    .evaluate((content) => (content.querySelector(".cm-placeholder") ? "" : content.textContent));

for (const [preset, recorded] of Object.entries(recordings)) {
  test(`the ${preset} preset does what ${preset} does`, async ({ page }) => {
    test.setTimeout(Object.keys(cases).length * 3_000);
    await page.goto("/");
    await page.locator("#preset").selectOption(preset);
    await expect(page.locator("#demo")).toHaveAttribute("data-preset", preset);
    const sheet = grid(page.locator("#demo"), 8);
    const differing: Record<string, unknown> = {};

    for (const [name, steps] of Object.entries(cases)) {
      const { cell, ...want } = recorded[name]!;
      await sheet.select("H8");
      await sheet.select("C5");
      await page.keyboard.press("Delete");
      for (const step of steps) {
        if (pressed.has(step)) await page.keyboard.press(step.replaceAll("-", "+"));
        else await page.keyboard.type(step);
        if (endsInName.test(step)) await expect(page.locator(".cm-tooltip-autocomplete")).toBeVisible();
      }
      const open = want.stored === undefined;
      const expected = JSON.stringify(open ? want : { cell, ...want });
      const until = JSON.stringify(open ? want : { cell });
      let got: object = await observe(page);
      for (let tries = 0; JSON.stringify(got) !== until && tries < 10; tries++) {
        await page.waitForTimeout(100);
        got = await observe(page);
      }
      if (!open) {
        await sheet.click("C5");
        got = { ...got, stored: await stored(page) };
      }
      if (JSON.stringify(got) !== expected) differing[name] = { got, expected: JSON.parse(expected) };
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
    }

    expect(differing).toEqual(Object.fromEntries(Object.keys(differences[preset]!).map((name) => [name, expect.anything()])));
  });
}
