import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { RequireSession } from './app/guards';
import { PlatformProvider } from './app/PlatformContext';
import { usePageChrome } from './app/usePageChrome';
import { AuditHistoryPage } from './features/admin/AuditHistoryPage';
import { ConfigurationPage } from './features/admin/ConfigurationPage';
import { RequireAdmin } from './features/admin/RequireAdmin';
import { ApprovalsPage } from './features/approvals/ApprovalsPage';
import { ArtifactPage } from './features/artifacts/ArtifactPage';
import { AskPage } from './features/ask/AskPage';
import { InitiativesPage } from './features/initiatives/InitiativesPage';
import { InitiativeLayout } from './features/shell/InitiativeLayout';
import { SignInCallback, SignInPage } from './features/shell/SignInPage';
import { HistoryPage } from './features/tasks/HistoryPage';
import { TaskPage } from './features/tasks/TaskPage';
import { WorkspacePage } from './features/workspaces/WorkspacePage';
import { WorkspacesPage } from './features/workspaces/WorkspacesPage';
import type { Runtime } from './runtime';

export function AppRoutes() {
  usePageChrome();
  return (
    <Routes>
      <Route path="/signin" element={<SignInPage />} />
      <Route path="/signin/callback" element={<SignInCallback />} />
      <Route element={<RequireSession />}>
        <Route path="/initiatives" element={<InitiativesPage />} />
        <Route path="/i/:initiativeId" element={<InitiativeLayout />}>
          <Route index element={<Navigate to="workspaces" replace />} />
          <Route path="workspaces" element={<WorkspacesPage />} />
          <Route path="workspaces/:workspaceId" element={<WorkspacePage />} />
          <Route path="ask" element={<AskPage />} />
          <Route path="workspaces/:workspaceId/tasks/:taskId" element={<TaskPage />} />
          <Route path="workspaces/:workspaceId/artifacts/:artifactId" element={<ArtifactPage />} />
          <Route path="tasks" element={<HistoryPage />} />
          <Route path="approvals" element={<ApprovalsPage />} />
          <Route element={<RequireAdmin />}>
            <Route path="admin" element={<ConfigurationPage />} />
            <Route path="admin/audit" element={<AuditHistoryPage />} />
          </Route>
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
