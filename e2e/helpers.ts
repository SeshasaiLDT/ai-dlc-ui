import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** Fail any request that leaves the application's own origin: the suite must run offline. */
export async function offline(page: Page) {
  const external: string[] = [];
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1') return route.continue();
    external.push(url.href);
    return route.abort();
  });
  return external;
}

export async function signIn(page: Page, persona: string, path = '/initiatives') {
  await page.goto(path);
  await page.getByRole('button', { name: persona }).click();
}

/** Automated WCAG A/AA rules, plus no sideways page scrolling at this viewport. */
export async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    results.violations.map(
      (violation) => `${violation.id}: ${violation.nodes.map((n) => n.target).join(' ')}`,
    ),
  ).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'horizontal page overflow').toBeLessThanOrEqual(0);
}

/** On narrow screens the sidebar is a drawer, closed until asked for. */
export async function openSidebar(page: Page) {
  const open = page.getByRole('button', { name: 'Open sidebar' });
  if (await open.isVisible()) await open.click();
}

/**
 * Sends one message from the conversation prompt. With `action`, uses the advanced controls to
 * run exactly that action and fills its extra fields by label; otherwise Auto routes it.
 */
export async function sendMessage(
  page: Page,
  text: string,
  options: { action?: string; fields?: Record<string, string> } = {},
) {
  await page.getByLabel('Message AI-DLC').fill(text);
  if (options.action) {
    const advanced = page.getByRole('button', { name: 'Advanced' });
    if ((await advanced.getAttribute('aria-expanded')) !== 'true') await advanced.click();
    await page.getByLabel(options.action, { exact: true }).check();
    for (const [label, value] of Object.entries(options.fields ?? {})) {
      await page.getByLabel(label).fill(value);
    }
  }
  await page.getByRole('button', { name: 'Send' }).click();
}
