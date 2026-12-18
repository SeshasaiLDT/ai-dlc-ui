import { expect, test } from '@playwright/test';
import { openSidebar, signIn } from './helpers';

/** Regenerates docs/screenshots. Opt in with SCREENSHOTS=1. */
test.skip(!process.env.SCREENSHOTS, 'set SCREENSHOTS=1 to regenerate');

type Shot = {
  name: string;
  persona: string;
  path: string;
  theme?: 'dark';
  /** Open the sidebar first (narrow screens keep it closed). */
  sidebar?: boolean;
};

const SHOTS: Shot[] = [
  {
    name: 'chat-new',
    persona: 'Dana Developer',
    path: '/i/atlas-travel/chat?workspace=ws-release',
  },
  {
    name: 'chat-conversation',
    persona: 'Dana Developer',
    path: '/i/atlas-travel/chat/ws-release/sess-consent',
  },
  {
    name: 'chat-conversation-dark',
    persona: 'Dana Developer',
    path: '/i/atlas-travel/chat/ws-release/sess-consent',
    theme: 'dark',
  },
  {
    name: 'chat-approval',
    persona: 'Riley Admin',
    path: '/i/atlas-travel/chat/ws-release/sess-consent',
  },
  {
    name: 'chat-clarification',
    persona: 'Dana Developer',
    path: '/i/atlas-travel/chat/ws-release/sess-help',
  },
  {
    name: 'chat-sidebar',
    persona: 'Dana Developer',
    path: '/i/atlas-travel/chat/ws-release/sess-consent',
    sidebar: true,
  },
  { name: 'workspaces', persona: 'Dana Developer', path: '/i/atlas-travel/workspaces' },
  {
    name: 'task',
    persona: 'Dana Developer',
    path: '/i/atlas-travel/workspaces/ws-release/tasks/task-partial',
  },
  {
    name: 'approval',
    persona: 'Riley Admin',
    path: '/i/atlas-travel/approvals?approval=approval-push',
  },
  { name: 'admin', persona: 'Riley Admin', path: '/i/atlas-travel/admin' },
  { name: 'connections', persona: 'Pat Platform', path: '/i/atlas-travel/admin/connections' },
  { name: 'models', persona: 'Pat Platform', path: '/i/atlas-travel/admin/models' },
];

for (const shot of SHOTS) {
  test(`screenshot ${shot.name}`, async ({ page }, info) => {
    if (shot.theme) {
      await page.addInitScript((theme) => localStorage.setItem('aidlc.theme', theme), shot.theme);
    }
    await signIn(page, shot.persona, shot.path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    if (shot.name.startsWith('chat-conversation') || shot.name === 'chat-approval') {
      await expect(page.getByLabel('AI-DLC response').first()).toBeVisible();
    }
    if (shot.name === 'chat-approval') {
      await page.getByRole('region', { name: /Approval request/ }).scrollIntoViewIfNeeded();
    }
    if (shot.sidebar) await openSidebar(page);
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: `docs/screenshots/${shot.name}-${info.project.name}.png` });
  });
}
