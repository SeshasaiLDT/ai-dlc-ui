import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

/** Regenerates docs/screenshots. Opt in with SCREENSHOTS=1. */
test.skip(!process.env.SCREENSHOTS, 'set SCREENSHOTS=1 to regenerate');

const PAGES: [string, string, string][] = [
  ['workspaces', 'Dana Developer', '/i/atlas-travel/workspaces'],
  ['ask', 'Dana Developer', '/i/atlas-travel/ask?workspace=ws-release'],
  ['task', 'Dana Developer', '/i/atlas-travel/workspaces/ws-release/tasks/task-partial'],
  ['approval', 'Riley Admin', '/i/atlas-travel/approvals?approval=approval-push'],
  ['admin', 'Riley Admin', '/i/atlas-travel/admin'],
];

for (const [name, persona, path] of PAGES) {
  test(`screenshot ${name}`, async ({ page }, info) => {
    await signIn(page, persona, path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: `docs/screenshots/${name}-${info.project.name}.png` });
  });
}
