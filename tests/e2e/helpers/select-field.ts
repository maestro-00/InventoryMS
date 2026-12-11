import { expect, type Page } from "@playwright/test";

export type SelectFieldChoice = string | { label: string };

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Chooses a value on either a native `<select>` or a Radix Select combobox.
 * Playwright's `selectOption` only works with native selects; catalogue and
 * inventory forms render Radix triggers.
 */
export async function selectFieldOption(
  page: Page,
  fieldLabel: string | RegExp,
  option: SelectFieldChoice,
) {
  const trigger = page.getByRole("combobox", { name: fieldLabel });
  await expect(trigger).toBeVisible({ timeout: 15_000 });

  const isNativeSelect = await trigger.evaluate(
    (element) => element.tagName.toLowerCase() === "select",
  );
  if (isNativeSelect) {
    if (typeof option === "string") {
      await trigger.selectOption(option);
    } else {
      await trigger.selectOption({ label: option.label });
    }
    return;
  }

  await trigger.focus();
  await trigger.press("ArrowDown");
  const listbox = page.getByRole("listbox");
  await expect(listbox).toBeVisible();

  const needle = typeof option === "string" ? option : option.label;
  const byName = listbox.getByRole("option", {
    name: new RegExp(escapeRegExp(needle), "i"),
  });
  if ((await byName.count()) > 0) {
    await byName.first().focus();
    await byName.first().press("Enter");
    if (await listbox.isVisible()) await page.keyboard.press("Escape");
    await expect(listbox).toBeHidden();
    return;
  }

  const byValue = listbox.locator(
    `[data-option-value="${needle}"], [data-value="${needle}"]`,
  );
  await expect(byValue.first()).toBeVisible();
  await byValue.first().focus();
  await byValue.first().press("Enter");
  if (await listbox.isVisible()) await page.keyboard.press("Escape");
  await expect(listbox).toBeHidden();
}
