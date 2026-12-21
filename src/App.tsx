import { BrowserRouter, Navigate, Route, Routes, useSearchParams } from 'react-router';
import { RequireSession } from './app/guards';
import { PlatformProvider } from './app/PlatformContext';
import { usePageChrome } from './app/usePageChrome';
import { AuditHistoryPage } from './features/admin/AuditHistoryPage';
import { ConfigurationPage } from './features/admin/ConfigurationPage';
import { OnboardForm, OnboardPage } from './features/admin/OnboardPage';
import {
  InitiativeEditPage,
  InitiativeManagementPage,
  PlatformAdminLayout,
} from './features/admin/InitiativeManagement';
import { RequireAdmin } from './features/admin/RequireAdmin';
import { ApprovalsPage } from './features/approvals/ApprovalsPage';
import { ArtifactPage } from './features/artifacts/ArtifactPage';
import { ConversationPage, NewChatPage } from './features/chat/ChatPage';
import { ConnectionsPage } from './features/connections/ConnectionsPage';
import { InitiativesPage } from './features/initiatives/InitiativesPage';
import { ModelsPage } from './features/models/ModelsPage';
import { InitiativeLayout } from './features/shell/InitiativeLayout';
import { SignInCallback, SignInPage } from './features/shell/SignInPage';
import { HistoryPage } from './features/tasks/HistoryPage';
import { TaskPage } from './features/tasks/TaskPage';
import { WorkspacePage } from './features/workspaces/WorkspacePage';
import { WorkspacesPage } from './features/workspaces/WorkspacesPage';
import type { Runtime } from './runtime';

/** The old Ask screen is now the conversation. Its workspace choice carries over. */
function AskRedirect() {
  const [params] = useSearchParams();
  return (
    <Navigate to={{ pathname: '../chat', search: params.toString() }} replace relative="path" />
  );
}

export function AppRoutes() {
  usePageChrome();
  return (
    <Routes>
      <Route path="/signin" element={<SignInPage />} />
      <Route path="/signin/callback" element={<SignInCallback />} />
      <Route element={<RequireSession />}>
        <Route path="/initiatives" element={<InitiativesPage />} />
        <Route path="/admin" element={<PlatformAdminLayout />}>
          <Route index element={<Navigate to="initiatives" replace />} />
          <Route path="initiatives" element={<InitiativeManagementPage />} />
          <Route path="initiatives/new" element={<OnboardForm global />} />
          <Route path="initiatives/:initiativeId" element={<InitiativeEditPage />} />
        </Route>
        <Route path="/i/:initiativeId" element={<InitiativeLayout />}>
          <Route index element={<Navigate to="chat" replace />} />
          <Route path="chat" element={<NewChatPage />} />
          <Route path="chat/:workspaceId/:sessionId" element={<ConversationPage />} />
          <Route path="workspaces" element={<WorkspacesPage />} />
          <Route path="workspaces/:workspaceId" element={<WorkspacePage />} />
          <Route path="ask" element={<AskRedirect />} />
          <Route path="workspaces/:workspaceId/tasks/:taskId" element={<TaskPage />} />
          <Route path="workspaces/:workspaceId/artifacts/:artifactId" element={<ArtifactPage />} />
          <Route path="tasks" element={<HistoryPage />} />
          <Route path="approvals" element={<ApprovalsPage />} />
          <Route element={<RequireAdmin />}>
            <Route path="admin" element={<ConfigurationPage />} />
            <Route path="admin/audit" element={<AuditHistoryPage />} />
          </Route>
          <Route element={<RequireAdmin access="connections" />}>
            <Route path="admin/connections" element={<ConnectionsPage />} />
            <Route path="admin/models" element={<ModelsPage />} />
          </Route>
          <Route element={<RequireAdmin access="platformAdmin" />}>
            <Route path="admin/onboard" element={<OnboardPage />} />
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
