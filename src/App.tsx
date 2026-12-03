import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { RequireSession } from './app/guards';
import { PlatformProvider } from './app/PlatformContext';
import { adminNav, everydayNav } from './app/nav';
import { EmptyState } from './components/states';
import { InitiativeLayout } from './features/shell/InitiativeLayout';
import { SignInCallback, SignInPage } from './features/shell/SignInPage';
import type { Runtime } from './runtime';

const Pending = ({ title }: { title: string }) => (
  <>
    <h1>{title}</h1>
    <EmptyState title="Not built yet." />
  </>
);

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/signin" element={<SignInPage />} />
      <Route path="/signin/callback" element={<SignInCallback />} />
      <Route element={<RequireSession />}>
        <Route path="/initiatives" element={<Pending title="Choose an initiative" />} />
        <Route path="/i/:initiativeId" element={<InitiativeLayout />}>
          <Route index element={<Navigate to="workspaces" replace />} />
          {[...everydayNav, ...adminNav].map((item) => (
            <Route key={item.id} path={item.path} element={<Pending title={item.label} />} />
          ))}
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/initiatives" replace />} />
    </Routes>
  );
}

export function App({ runtime }: { runtime: Runtime }) {
  return (
    <PlatformProvider runtime={runtime}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </PlatformProvider>
  );
}
