import { expect, test } from '@playwright/test';

/**
 * The real platform-mode sign-in code path: authorization code with PKCE against an identity
 * provider and platform that are both answered by this test. No fixtures from the app are used.
 */
const ORIGIN = 'http://127.0.0.1:4319';
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

test.skip(({ isMobile }) => isMobile, 'protocol check, viewport independent');

test('signs in with PKCE, sends the access token, and expires on 401', async ({ page }) => {
  let challenge = '';
  let nonce: string | null = null;
  let expired = false;
  const bearer: (string | undefined)[] = [];

  await page.route(`${ORIGIN}/idp/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('openid-configuration')) {
      return route.fulfill({
        json: {
          issuer: `${ORIGIN}/idp`,
          authorization_endpoint: `${ORIGIN}/idp/authorize`,
          token_endpoint: `${ORIGIN}/idp/token`,
        },
      });
    }
    if (url.pathname.endsWith('/authorize')) {
      expect(url.searchParams.get('response_type')).toBe('code');
      expect(url.searchParams.get('code_challenge_method')).toBe('S256');
      expect(url.searchParams.has('client_secret')).toBe(false);
      challenge = url.searchParams.get('code_challenge') ?? '';
      nonce = url.searchParams.get('nonce');
      const back = new URL(url.searchParams.get('redirect_uri')!);
      back.searchParams.set('code', 'one-time-code');
      back.searchParams.set('state', url.searchParams.get('state')!);
      return route.fulfill({ status: 302, headers: { location: back.href } });
    }
    const form = new URLSearchParams(route.request().postData() ?? '');
    expect(form.get('code_verifier')).toBeTruthy();
    expect(form.has('client_secret')).toBe(false);
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: `${ORIGIN}/idp`,
      aud: 'aidlc-ui-test',
      sub: 'user-1',
      name: 'Pat Example',
      iat: now,
      exp: now + 600,
      ...(nonce ? { nonce } : {}),
    };
    return route.fulfill({
      json: {
        access_token: 'access-token-1',
        token_type: 'Bearer',
        expires_in: 600,
        id_token: `${encode({ alg: 'RS256' })}.${encode(claims)}.sig`,
      },
    });
  });
  await page.route(`${ORIGIN}/invocations`, (route) => {
    bearer.push(route.request().headers().authorization);
    if (expired) return route.fulfill({ status: 401, json: { error: 'authentication_failed' } });
    const { operation } = route.request().postDataJSON() as { operation: string };
    return operation === 'audit.list'
      ? route.fulfill({ status: 403, json: { error: 'authorization_failed' } })
      : route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.goto(`${ORIGIN}/i/team-one/workspaces`);
  await page.getByRole('button', { name: 'Continue with your organization' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/i/team-one/workspaces`);
  await expect(page.getByText('Pat Example')).toBeVisible();
  await expect(page.getByText('No active workspaces.')).toBeVisible();
  expect(challenge).not.toBe('');
  expect(new Set(bearer)).toEqual(new Set(['Bearer access-token-1']));

  expired = true;
  await page.getByLabel('Status').selectOption('archived');
  await expect(page.getByText('Your session expired.')).toBeVisible();
});
