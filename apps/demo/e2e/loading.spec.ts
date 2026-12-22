import { expect, test } from "@playwright/test";
import { demoGrid, formula } from "./grid";

test("the first sheet is in place before the editor loads", async ({ page }) => {
  const demo = page.locator("#demo");
  const layout = async () => {
    await page.evaluate(() => document.fonts.ready);
    return demo.evaluate((root) =>
      [".fx", ".editor", ".mode", ".sheet-grid", ".sheet-tabs", "#separator", "#dialect", ".tree"].flatMap((selector) => {
        const { x, y, width, height } = root.querySelector(selector)!.getBoundingClientRect();
        return [x, y, width, height];
      }),
    );
  };

  const preview = demo.locator(".sheet-preview");
  await page.goto("/");
  await expect(demo.getByTestId("data-grid-canvas")).toBeVisible();
  await expect(preview).toBeHidden();
  const live = await layout();

  await page.route("**/*.js", (route) => route.abort());
  await page.reload();
  await expect(preview).toBeVisible();
  await expect(preview.locator("[data-active]")).toHaveText("774");
  await expect(demo.locator(".cell-editor")).toBeHidden();
  expect(await layout()).toEqual(live);
});

test("the production demo closes brackets by default in both editors", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#mode")).toHaveText("ready");
  await expect(page.getByRole("checkbox", { name: "Close brackets" })).toBeChecked();
  await expect(page.locator("#demo")).toHaveAttribute("data-close-brackets", "true");
  await demoGrid(page).select("E4");
  await page.keyboard.type("=SUM(");
  const cell = page.getByRole("textbox", { name: "Cell" });
  await expect(cell).toHaveText("=SUM()");
  await expect(formula(page)).toHaveText("=SUM()");
});

test("concurrent mounts initialize the calculation engine once", async ({ page }) => {
  const response = page.waitForResponse("**/*.wasm");
  let requests = 0;
  let release!: () => void;
  let requested!: () => void;
  const loading = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    requested = resolve;
  });
  await page.route("**/*.wasm", async (route) => {
    requests++;
    requested();
    await loading;
    // Replaying compressed bytes depends on the API client's codec support.
    await route.fulfill({ response: await route.fetch({ headers: { "accept-encoding": "identity" } }) });
  });
  await page.goto("/");
  await started;
  // Switch dialect while the first mount is still loading, as on a slow connection.
  await page.locator("#dialect").selectOption("googleSheets");
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  release();
  const wasm = await response;
  expect(wasm.ok()).toBe(true);
  await wasm.finished();
  await expect(page.locator("#demo")).toHaveAttribute("data-dialect", "googleSheets");
  expect(requests).toBe(1);
  await demoGrid(page).select("E4");
  expect(await page.pageErrors()).toEqual([]);
});
