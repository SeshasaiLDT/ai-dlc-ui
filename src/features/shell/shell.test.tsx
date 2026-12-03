import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { safeReturnTo } from '../../auth/types';
import { createDemoRuntime } from '../../demo/runtime';
import { DEMO_EXPIRED_KEY } from '../../demo/store';
import { devTokenAuth } from '../../auth/adapters';
import { createCall, httpTransport } from '../../platform/client';
import { createPlatformRuntime } from '../../platformRuntime';
import { renderApp } from '../../test/render';

describe('protected routes', () => {
  it('sends a signed-out visitor to sign-in and returns them to the deep link', async () => {
    const { router } = renderApp('/i/atlas-travel/approvals', { persona: null });
    await userEvent.click(await screen.findByRole('button', { name: 'Dana Developer' }));
    expect(await screen.findByRole('heading', { name: 'Approvals' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/i/atlas-travel/approvals');
  });

  it('shows nothing from an initiative the server does not authorize', async () => {
    renderApp('/i/field-operations/workspaces', { persona: 'riley' });
    expect(await screen.findByRole('alert')).toHaveTextContent('do not have access');
    expect(screen.queryByRole('navigation', { name: 'Primary' })).not.toBeInTheDocument();
  });

  it('lists administration only when the server permits it', async () => {
    const developer = renderApp('/i/atlas-travel/workspaces', { persona: 'dana' });
    let nav = await screen.findByRole('navigation', { name: 'Primary' });
    expect(within(nav).queryByText('Administration')).not.toBeInTheDocument();
    developer.unmount();

    renderApp('/i/atlas-travel/workspaces', { persona: 'riley' });
    nav = await screen.findByRole('navigation', { name: 'Primary' });
    expect(within(nav).getByText('Administration')).toBeInTheDocument();
  });

  it('expires the session on a 401 from any request', async () => {
    sessionStorage.setItem(DEMO_EXPIRED_KEY, '1');
    const { router } = renderApp('/i/atlas-travel/workspaces');
    expect(await screen.findByText(/session expired/i)).toBeInTheDocument();
    expect(router.state.location.search).toContain('returnTo');
  });

  it('expires a session at its expiry time without waiting for a request', async () => {
    const runtime = createDemoRuntime();
    runtime.auth.restore = async () => ({
      token: 'demo:dana',
      subject: 'dana',
      displayName: 'Dana',
      expiresAt: Date.now() + 100,
    });
    renderApp('/i/atlas-travel/workspaces', { runtime });
    expect(await screen.findByText(/session expired/i)).toBeInTheDocument();
  });
});

describe('platform mode', () => {
  it('offers no sign-in at all when no identity provider is configured', async () => {
    const runtime = createPlatformRuntime({ DEV: false } as ImportMetaEnv);
    renderApp('/i/atlas-travel/workspaces', { persona: null, runtime });
    expect(await screen.findByText('Sign-in is not configured.')).toBeInTheDocument();
    // The platform build is composed from platform adapters, never fixtures.
    expect(runtime.mode).toBe('platform');
    expect(runtime.ext.admin?.rollback).toBeUndefined();
  });

  it('ignores the development token mode in a production build', () => {
    const runtime = createPlatformRuntime({
      DEV: false,
      VITE_AUTH_MODE: 'dev-token',
    } as unknown as ImportMetaEnv);
    expect(runtime.auth.kind).toBe('unconfigured');
  });

  it('sends the platform envelope with the bearer credential and maps failures', async () => {
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response('{"error":"authorization_failed"}', { status: 403 }),
    );
    const call = createCall(
      httpTransport('/invocations', fetcher),
      { token: 'tok', isCurrent: () => true },
      vi.fn(),
    );
    await expect(call('workspace.list', { initiative_id: 'a' })).rejects.toMatchObject({
      status: 403,
      code: 'authorization_failed',
    });
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('/invocations');
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer tok' });
    expect(JSON.parse(String(init?.body))).toEqual({
      operation: 'workspace.list',
      request: { initiative_id: 'a' },
    });
  });

  it('never treats a non-JSON answer as success', async () => {
    const call = createCall(
      httpTransport('/invocations', async () => new Response('<html>', { status: 200 })),
      { token: 'tok', isCurrent: () => true },
      vi.fn(),
    );
    await expect(call('workspace.list', { initiative_id: 'a' })).rejects.toMatchObject({
      code: 'invalid_response',
    });
  });

  it('gives each development token its own local state key', async () => {
    const auth = devTokenAuth();
    const first = await auth.signIn({ returnTo: '/', credential: 'token-one' });
    const other = await auth.signIn({ returnTo: '/', credential: 'token-two' });
    const again = await auth.signIn({ returnTo: '/', credential: 'token-one' });
    expect(first!.subject).not.toBe(other!.subject);
    expect(again!.subject).toBe(first!.subject);
    expect(first!.subject).not.toContain('token-one');
  });

  it('accepts only in-application return destinations', () => {
    expect(safeReturnTo('//evil.example')).toBe('/initiatives');
    expect(safeReturnTo('https://evil.example')).toBe('/initiatives');
    expect(safeReturnTo('/\\evil')).toBe('/initiatives');
    expect(safeReturnTo('/i/a/tasks')).toBe('/i/a/tasks');
  });
});
