import { expect, type Page, test } from "@playwright/test";
import { cases, differences, keys, numbersCases, type Recorded, sheetsCases } from "./parity/cases";
import excel from "./parity/excel.json" with { type: "json" };
import googleSheets from "./parity/googleSheets.json" with { type: "json" };
import numbers from "./parity/numbers.json" with { type: "json" };
import { demoGrid, editorText, formula, mode, readEditor, settledList, useDialect } from "./grid";

const recordings: Record<string, Record<string, Recorded>> = { excel, googleSheets, numbers };
const casesOf: Record<string, typeof cases> = { excel: cases, googleSheets: { ...cases, ...sheetsCases }, numbers: numbersCases };

test("each app has recorded every case, and only the cases", () => {
  for (const [app, recorded] of Object.entries(recordings)) expect(Object.keys(recorded).sort()).toEqual(Object.keys(casesOf[app]!).sort());
  for (const [app, differing] of Object.entries(differences))
    for (const name of Object.keys(differing)) expect(recordings[app]![name]).toBeDefined();
});

const pressed = new Set<string>(keys);
const endsInName = /^=([^"]*[(,+\-*/&])?[A-Z]+$/;

async function observe(page: Page, caret: boolean) {
  const content = page.locator(".cm-content:focus");
  if (await content.count()) return readEditor(content, caret);
  return { cell: await page.locator("#demo .sheet-grid").getAttribute("data-active") };
}

const modifiers: Record<string, "Shift" | "ControlOrMeta"> = { Shift: "Shift", Mod: "ControlOrMeta" };

for (const [dialect, recorded] of Object.entries(recordings)) {
  test(`the ${dialect} dialect does what ${dialect} does`, async ({ page }) => {
    test.setTimeout(Object.keys(casesOf[dialect]!).length * 3_000);
    await page.goto("/");
    await useDialect(page, dialect);
    // Replay the recorded unpaired input. Formula tests cover optional bracket closing.
    await page.getByRole("checkbox", { name: "Close brackets" }).uncheck();
    const sheet = demoGrid(page);

    for (const [name, entry] of Object.entries(casesOf[dialect]!)) {
      await test.step(name, async () => {
        const { cell, ...want } = differences[dialect]?.[name]?.ours ?? recorded[name]!;
        const { data = {}, steps } = "steps" in entry ? entry : { steps: entry };
        await sheet.select("H8");
        // Tab leaves each filled cell, so that the next one down is not already selected.
        for (const [cell, input] of Object.entries({ ...data, C5: data.C5 ?? "" })) {
          await sheet.select(cell);
          if (input) {
            await page.keyboard.type(input);
            await page.keyboard.press("Tab");
          } else await page.keyboard.press("Delete");
        }
        if (data.C5) await sheet.select("C5");
        for (const step of steps) {
          const [, modifier, clicked, at, to] = /^(?:(Shift|Mod)-)?(click|dblclick|drag):(\w+)(?::(\w+))?$/.exec(step) ?? [];
          if (to) await sheet.drag(at!, to);
          else if (at)
            await sheet.click(at, { modifier: modifier ? modifiers[modifier] : undefined, clickCount: clicked === "dblclick" ? 2 : 1 });
          else if (step === "bar") await formula(page).click();
          else if (step.startsWith("wait:")) await page.waitForTimeout(Number(step.slice(5)));
          else if (step.startsWith("tab:")) await page.getByRole("tab", { name: step.slice(4) }).click();
          else if (pressed.has(step)) await page.keyboard.press(step.replaceAll("-", "+"));
          else await page.keyboard.type(step);
          if (endsInName.test(step)) await expect(page.locator(settledList)).toBeVisible();
        }
        const open = want.stored === undefined;
        const shown = open ? want : cell === undefined ? {} : { cell };
        // What the recording has: an open entry recorded without its caret is checked for its text alone,
        // and an ended one without its cell for what C5 holds alone.
        const observed = async (): Promise<object> => {
          const got: Record<string, unknown> = await observe(page, "anchor" in shown || "head" in shown);
          return Object.fromEntries(Object.keys(shown).map((key) => [key, got[key]]));
        };
        await expect.poll(observed, { timeout: 1000 }).toEqual(shown);
        if (!open) {
          await sheet.click("C5");
          await expect.poll(() => editorText(formula(page))).toBe(want.stored);
        }
        // Cases can leave a sheet tab focused. Explicitly target the editor for cleanup.
        if ((await mode(page).textContent()) !== "ready") await formula(page).focus();
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
        // In Excel, the argument hint and the list each take an Escape before the entry.
        if (await page.locator(".cm-editor.cm-focused").count()) await page.keyboard.press("Escape");
        await expect(mode(page)).toHaveText("ready");
      });
    }
  });
}
