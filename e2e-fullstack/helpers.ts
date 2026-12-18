/** Shared by the full-stack specs: sign-in, direct platform calls and the test server's controls. */
import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const API = 'http://127.0.0.1:8090';
export const INITIATIVE = 'travel-platform';
export const token = (subject: string) => `token-${subject}`;

export async function signIn(page: Page, subject: string, path = '/initiatives') {
  await page.goto(path);
  await page.getByLabel('Development bearer token').fill(token(subject));
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** Calls the platform as another client would, bypassing the console. */
export async function platform(
  request: APIRequestContext,
  subject: string,
  operation: string,
  body: object,
) {
  const response = await request.post(`${API}/invocations`, {
    headers: { Authorization: `Bearer ${token(subject)}` },
    data: { operation, request: body },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: response.status(), body: (await response.json()) as any };
}

/** Arranges a scenario on the test server. Not part of the platform. */
export async function control(request: APIRequestContext, action: string, body: object = {}) {
  const response = await request.post(`${API}/__control/${action}`, { data: body });
  expect(response.status()).toBe(200);
  return response.json();
}
