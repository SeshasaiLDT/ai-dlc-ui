import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { CAPABILITIES, type Capability } from '../../app/capabilities';
import { initiativePath } from '../../app/nav';
import { usePlatform } from '../../app/PlatformContext';
import { useCurrentWorkspace } from '../../app/workspaceContext';
import { EmptyState, ErrorState, Loading } from '../../components/states';
import { Markdown } from '../../components/Markdown';
import { clearSubmission } from './submission';
import { useInitiative } from '../shell/InitiativeLayout';
import { CreateWorkspaceDialog } from '../workspaces/CreateWorkspaceDialog';
import { Clarification } from './Clarification';
import { Composer, type Preset } from './Composer';
import { allPages, useSessions, useWorkspaces } from './data';
import { TaskTurn } from './TaskTurn';
import { buildTurns, unanswered } from './turns';
import { useTurnSender, type TurnSender } from './useTurnSender';

/** /i/:initiative/chat: a new conversation in the chosen workspace. */
export function NewChatPage() {
  const { initiativeId, access } = useInitiative();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [params] = useSearchParams();
  const [current] = useCurrentWorkspace(initiativeId);
  const workspaces = useWorkspaces(initiativeId);
  const wanted = params.get('workspace') ?? current?.id;
  const selected =
    workspaces.data?.find((item) => item.workspace_id === wanted) ?? workspaces.data?.[0];

  if (workspaces.isPending) return <Loading label="Loading workspaces…" />;
  if (workspaces.error) {
    return <ErrorState error={workspaces.error} onRetry={() => void workspaces.refetch()} />;
  }
  if (!selected) {
    return (
      <div className="chat-empty">
        <h1>Create a workspace first</h1>
        <EmptyState title="Conversations happen inside a workspace.">
          {access.canCreateWorkspace ? (
            <button type="button" className="primary" onClick={() => setCreating(true)}>
              New workspace
            </button>
          ) : (
            <p>Your role cannot create one. Ask a workspace owner to share one with you.</p>
          )}{' '}
          <Link to={initiativePath(initiativeId, 'workspaces')}>Go to workspaces</Link>
        </EmptyState>
        {creating ? (
          <CreateWorkspaceDialog
            initiativeId={initiativeId}
            onClose={() => setCreating(false)}
            onCreated={(workspace) => {
              setCreating(false);
              navigate(
                `${initiativePath(initiativeId, 'chat')}?workspace=${encodeURIComponent(workspace.workspace_id)}`,
              );
            }}
          />
        ) : null}
      </div>
    );
  }
  return (
    <Chat
      key={selected.workspace_id}
      workspaceId={selected.workspace_id}
      workspaceName={selected.name}
      sessionId={null}
    />
  );
}

/** /i/:initiative/chat/:workspace/:session: an existing conversation, reopened from the platform. */
export function ConversationPage() {
  const { workspaceId = '', sessionId = '' } = useParams();
  const { initiativeId } = useInitiative();
  const workspaces = useWorkspaces(initiativeId);
  const name =
    workspaces.data?.find((item) => item.workspace_id === workspaceId)?.name ?? workspaceId;
  return (
    <Chat key={sessionId} workspaceId={workspaceId} workspaceName={name} sessionId={sessionId} />
  );
}

function Chat({
  workspaceId,
  workspaceName,
  sessionId,
}: {
  workspaceId: string;
  workspaceName: string;
  sessionId: string | null;
}) {
  const { initiativeId, access } = useInitiative();
  const [, setCurrent] = useCurrentWorkspace(initiativeId);
  const sender = useTurnSender({ initiativeId, workspaceId, sessionId });
  const [preset, setPreset] = useState<{ value: Preset; version: number } | null>(null);
  const sessions = useSessions(initiativeId, workspaceId);
  const title = sessionId
    ? sessions.data?.items.find((item) => item.session_id === sessionId)?.title || 'Conversation'
    : null;

  useEffect(() => {
    setCurrent({ id: workspaceId, name: workspaceName });
  }, [workspaceId, workspaceName, setCurrent]);

  // What the platform granted decides what is offered; it still authorizes every request.
  const granted = CAPABILITIES.filter((item) => access.capabilities.includes(item));
  const capabilities: readonly Capability[] =
    granted.length || !access.capabilities.length ? granted : CAPABILITIES;
  const cannotStart = access.capabilities.length === 0;

  return (
    <div className="chat">
      <div className="thread-scroll">
        {sessionId ? (
          <Thread
            workspaceId={workspaceId}
            sessionId={sessionId}
            title={title ?? 'Conversation'}
            sender={sender}
            capabilities={capabilities}
            onChoose={(capability, text) =>
              setPreset({ value: { capability, text }, version: (preset?.version ?? 0) + 1 })
            }
          />
        ) : (
          <Welcome
            workspaceName={workspaceName}
            capabilities={capabilities}
            blocked={cannotStart}
          />
        )}
      </div>
      <div className="composer-dock">
        <Recovery sender={sender} workspaceId={workspaceId} />
        <Composer
          key={preset?.version ?? 0}
          sender={sender}
          capabilities={capabilities}
          preset={preset?.value}
          disabledReason={
            cannotStart ? 'Your role in this initiative can read work but not start it.' : null
          }
        />
      </div>
    </div>
  );
}

function Welcome({
  workspaceName,
  capabilities,
  blocked,
}: {
  workspaceName: string;
  capabilities: readonly Capability[];
  blocked: boolean;
}) {
  return (
    <div className="welcome">
      <h1>What should we work on?</h1>
      <p className="lede">
        Working in <strong>{workspaceName}</strong>. Describe what you need in your own words.
        AI-DLC routes the request, shows its progress here, and asks before anything governed
        changes.
      </p>
      {blocked ? (
        <p className="notice">Your role in this initiative can read work but not start it.</p>
      ) : capabilities.length ? (
        <p className="meta">
          Available to you: {capabilities.map((item) => CAPABILITY_NAMES[item]).join(', ')}.
        </p>
      ) : null}
    </div>
  );
}

const CAPABILITY_NAMES: Record<Capability, string> = {
  investigation: 'Investigate',
  change_impact: 'Analyze Impact',
  code_analysis: 'Analyze Code',
  implementation: 'Implement',
  verification: 'Verify',
};

/** A submission that stopped part-way. Continuing finishes the same task; it never creates a second. */
function Recovery({ sender, workspaceId }: { sender: TurnSender; workspaceId: string }) {
  const { initiativeId } = useInitiative();
  const pending = sender.unfinished;
  if (!pending) return null;
  const taskLink = (taskId: string) =>
    initiativePath(initiativeId, 'workspaces', workspaceId, 'tasks', taskId);
  return (
    <div className="state state-error" role="alert">
      <p>
        <strong>“{pending.draft.title}” was not fully submitted.</strong> {pending.problem}
      </p>
      {pending.phase === 'incomplete' ? (
        <>
          <p>The task exists. Continuing finishes the same task.</p>
          <div className="actions">
            <Link to={taskLink(pending.taskId!)}>View the task</Link>
            <button
              type="button"
              className="primary"
              onClick={() => void sender.run({ kind: 'continue', draft: pending.draft })}
            >
              Continue this task
            </button>
            <button type="button" onClick={() => clearSubmission(sender.key)}>
              Dismiss
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            The task may or may not have been created. Check the workspace’s tasks before submitting
            again.
          </p>
          <div className="actions">
            <Link to={initiativePath(initiativeId, 'workspaces', workspaceId)}>Check tasks</Link>
            <button type="button" onClick={() => clearSubmission(sender.key)}>
              I checked, start over
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Thread({
  workspaceId,
  sessionId,
  title,
  sender,
  capabilities,
  onChoose,
}: {
  workspaceId: string;
  sessionId: string;
  title: string;
  sender: TurnSender;
  capabilities: readonly Capability[];
  onChoose: (capability: Capability, text: string) => void;
}) {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  const end = useRef<HTMLDivElement>(null);
  const scope = { initiative_id: initiativeId, workspace_id: workspaceId };
  const events = useQuery({
    queryKey: [initiativeId, 'conversation', sessionId, 'events'],
    queryFn: () =>
      allPages((cursor) =>
        call('session.events', {
          ...scope,
          session_id: sessionId,
          limit: 100,
          ...(cursor ? { cursor } : {}),
        }),
      ),
  });
  const tasks = useQuery({
    queryKey: [initiativeId, 'conversation', workspaceId, 'tasks'],
    queryFn: () =>
      allPages((cursor) =>
        call('task.list', { ...scope, limit: 100, ...(cursor ? { cursor } : {}) }),
      ),
  });

  const turns =
    events.data && tasks.data ? buildTurns(events.data.items, tasks.data.items, sessionId) : [];
  const waiting = unanswered(turns);
  const count = turns.length + (waiting ? 1 : 0);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [count]);

  return (
    <div className="thread">
      <h1 className="chat-title">{title}</h1>
      {events.isPending || tasks.isPending ? <Loading label="Opening the conversation…" /> : null}
      {events.error || tasks.error ? (
        <ErrorState
          error={events.error ?? tasks.error}
          onRetry={() => {
            void events.refetch();
            void tasks.refetch();
          }}
        />
      ) : null}
      {events.data && !events.data.complete ? (
        <p className="notice">Only the first part of a very long conversation is shown.</p>
      ) : null}
      <ol className="turns" aria-label="Conversation">
        {turns.map((turn) => (
          <li key={turn.key} className="turn">
            {turn.kind === 'user' ? (
              <article className="msg msg-user" aria-label="You">
                <p className="msg-text">{turn.text}</p>
              </article>
            ) : turn.kind === 'assistant' ? (
              <article className="msg msg-agent" aria-label="AI-DLC">
                <Markdown text={turn.text} />
              </article>
            ) : (
              <p className="notice">{turn.text}</p>
            )}
            {turn.taskId ? (
              <TaskTurn
                workspaceId={workspaceId}
                taskId={turn.taskId}
                requestText={turn.text}
                retrying={sender.sending}
                onRetry={(text) => void sender.run({ kind: 'auto', text })}
              />
            ) : null}
          </li>
        ))}
        {waiting ? (
          <li key="clarification" className="turn">
            <Clarification
              text={waiting.text}
              sessionId={sessionId}
              sender={sender}
              capabilities={capabilities}
              onChoose={onChoose}
            />
          </li>
        ) : null}
      </ol>
      <div ref={end} />
    </div>
  );
}
