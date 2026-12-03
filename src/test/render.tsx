import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { AppRoutes } from '../App';
import { PlatformProvider } from '../app/PlatformContext';
import { createDemoRuntime } from '../demo/runtime';
import type { Runtime } from '../runtime';

/** Signs in as a fixture persona and renders the whole application at `path`. */
export function renderApp(
  path: string,
  {
    persona = 'dana',
    runtime = createDemoRuntime(),
  }: { persona?: string | null; runtime?: Runtime } = {},
) {
  if (persona) sessionStorage.setItem('aidlc.demo.persona', persona);
  const router = createMemoryRouter([{ path: '*', element: <AppRoutes /> }], {
    initialEntries: [path],
  });
  const view = render(
    <PlatformProvider runtime={runtime}>
      <RouterProvider router={router} />
    </PlatformProvider>,
  );
  return { ...view, router, runtime };
}
