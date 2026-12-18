import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { usePlatform, useSession } from '../../app/PlatformContext';
import { Dialog } from '../../components/Dialog';
import { describeError } from '../../platform/errors';
import type {
  AccessMode,
  AssignmentSlot,
  AssignmentTarget,
  AssignmentView,
  ConnectionTarget,
  ConnectionView,
  KnowledgeIsolation,
} from '../../platform/types';
import { useInitiative } from '../shell/InitiativeLayout';
import {
  ACCESS_LABELS,
  assignmentsKey,
  describeTarget,
  hasCode,
  ISOLATION,
  RESOURCE_GROUPS,
  useScope,
} from './data';

function useDebounced<T>(value: T, delay = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

const TARGET_NOUN: Record<string, [string, string]> = {
  git_repository: ['Repository', 'repositories'],
  knowledge: ['Table', 'tables'],
};

/** Choose the connection, the access and the target that serve one resource of the initiative. */
export function AssignDialog({
  slot,
  existing,
  connections,
  onClose,
  onSaved,
}: {
  slot: AssignmentSlot;
  existing: AssignmentView | null;
  connections: ConnectionView[];
  onClose: () => void;
  onSaved: (view: AssignmentView) => void;
}) {
  const { initiativeId, access: caller } = useInitiative();
  const { call, runtime } = usePlatform();
  const { token } = useSession();
  const client = useQueryClient();
  const scope = useScope();
  const ids = useId();
  const type = slot.resource_type;
  const kind = RESOURCE_GROUPS.find(([id]) => id === type)?.[2] ?? 'resource';

  // The assignment these choices were started from. Its revision goes with the change.
  const [base, setBase] = useState(existing);
  const current = base?.status === 'active' ? base : null;
  const candidates = connections.filter(
    (item) =>
      item.resource_type === type &&
      item.initiatives.includes(initiativeId) &&
      (item.status === 'enabled' || item.connection_id === current?.connection_id),
  );
  const [connectionId, setConnectionId] = useState(
    candidates.find((item) => item.connection_id === existing?.connection_id)?.connection_id ??
      candidates[0]?.connection_id ??
      '',
  );
  const connection = candidates.find((item) => item.connection_id === connectionId);
  const [access, setAccess] = useState<AccessMode>(current?.access ?? 'read_only');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<ConnectionTarget['attributes'] | null>(
    current && current.connection_id === connectionId
      ? (current.target as Record<string, string>)
      : null,
  );
  const [isolation, setIsolation] = useState<KnowledgeIsolation>(
    current?.target.isolation ?? 'filtered_shared_location',
  );
  const [reloadFailed, setReloadFailed] = useState(false);
  const locked = useRef(false);

  const writeBlocked = !slot.write_allowed
    ? type === 'knowledge'
      ? 'Knowledge sources are only ever read.'
      : `This initiative's configuration does not allow writes to this ${kind}. Enable that write policy under Configuration first.`
    : connection?.access === 'read_only'
      ? 'The chosen connection is read-only.'
      : null;
  const chosenAccess: AccessMode = writeBlocked ? 'read_only' : access;

  const picksTarget = type === 'git_repository' || type === 'knowledge';
  const search = useDebounced(query.trim());
  const targets = useQuery({
    queryKey: [initiativeId, 'connection-targets', connectionId, search],
    enabled: !!connection && type !== 'servicenow',
    queryFn: async () =>
      (
        await call('connection.targets', {
          connection_id: connectionId,
          ...scope,
          ...(search ? { query: search } : {}),
        })
      ).items,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
  const options = runtime.ext.options;
  const profile = useQuery({
    queryKey: [initiativeId, 'options'],
    enabled: type === 'jira' && !!options,
    queryFn: () => options!.get(token, { initiative_id: initiativeId }),
  });

  const matches = (target: ConnectionTarget) =>
    !!picked &&
    (type === 'git_repository'
      ? target.attributes.owner === picked.owner &&
        target.attributes.repository === picked.repository
      : target.attributes.table === picked.table &&
        (target.attributes.namespace ?? null) === (picked.namespace ?? null));
  const target = (): AssignmentTarget | null => {
    if (!picksTarget) return {};
    if (!picked) return null;
    return type === 'git_repository'
      ? { owner: picked.owner, repository: picked.repository }
      : { table: picked.table, namespace: picked.namespace ?? null, isolation };
  };

  const save = useMutation({
    mutationFn: () =>
      call('connection.assign', {
        initiative_id: initiativeId,
        connection_id: connectionId,
        logical_resource_id: slot.logical_resource_id,
        access: chosenAccess,
        target: target()!,
        expected_revision: base?.revision ?? null,
      }),
    onSuccess: onSaved,
    onSettled: () => {
      locked.current = false;
    },
  });
  const stale = hasCode(save.error, 'stale_assignment');
  const loadCurrent = async () => {
    try {
      const latest = await client.fetchQuery({
        queryKey: assignmentsKey(initiativeId),
        queryFn: () => call('connection.assignments', { initiative_id: initiativeId }),
        staleTime: 0,
      });
      setBase(
        latest.items.find(
          (item) =>
            item.resource_type === type && item.logical_resource_id === slot.logical_resource_id,
        ) ?? null,
      );
      setReloadFailed(false);
      save.reset();
    } catch {
      setReloadFailed(true);
    }
  };

  const title = `${current ? 'Change' : 'Assign'} ${slot.logical_resource_id}`;
  if (!candidates.length) {
    return (
      <Dialog title={title} onClose={onClose}>
        <p>
          No enabled connection for a {kind} is available to this initiative.{' '}
          {caller.platformAdmin
            ? 'Add one, or add this initiative to an existing connection.'
            : 'Ask a platform administrator to make one available.'}
        </p>
        <div className="actions">
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </Dialog>
    );
  }

  const [noun, plural] = TARGET_NOUN[type] ?? ['Target', 'targets'];
  const nameOf = (id: string) =>
    connections.find((item) => item.connection_id === id)?.display_name ?? id;
  const ready = !!connection && !!target() && !stale;

  return (
    <Dialog title={title} onClose={onClose}>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (!ready || locked.current) return;
          locked.current = true;
          save.mutate();
        }}
      >
        <p>
          <strong>{slot.label}</strong>
          <br />
          <span className="meta">
            Currently:{' '}
            {current
              ? `${nameOf(current.connection_id)} · ${ACCESS_LABELS[current.access] ?? current.access}${describeTarget(current) ? ` · ${describeTarget(current)}` : ''}`
              : 'not connected'}
          </span>
        </p>

        <label htmlFor={`${ids}-connection`}>Connection</label>
        <select
          id={`${ids}-connection`}
          value={connectionId}
          onChange={(event) => {
            setConnectionId(event.target.value);
            setPicked(null);
            setQuery('');
          }}
        >
          {candidates.map((item) => (
            <option key={item.connection_id} value={item.connection_id}>
              {item.display_name} ({item.provider_label}
              {item.status === 'enabled' ? '' : ', disabled'})
            </option>
          ))}
        </select>

        <fieldset aria-describedby={writeBlocked ? `${ids}-write` : undefined}>
          <legend>Access</legend>
          {(['read_only', 'read_write'] as const).map((mode) => (
            <label className="check" key={mode}>
              <input
                type="radio"
                name={`${ids}-access`}
                checked={chosenAccess === mode}
                disabled={mode === 'read_write' && !!writeBlocked}
                onChange={() => setAccess(mode)}
              />
              {ACCESS_LABELS[mode]}
            </label>
          ))}
          {writeBlocked ? (
            <p className="meta" id={`${ids}-write`}>
              Read and write is not available: {writeBlocked}
            </p>
          ) : null}
        </fieldset>

        {picksTarget ? (
          <fieldset>
            <legend>{noun}</legend>
            <label htmlFor={`${ids}-search`}>Search {plural}</label>
            <input
              id={`${ids}-search`}
              type="search"
              value={query}
              autoComplete="off"
              onChange={(event) => setQuery(event.target.value)}
            />
            <p className="meta" role="status">
              {targets.isFetching
                ? `Searching ${plural}…`
                : targets.data
                  ? `${targets.data.length} ${targets.data.length === 1 ? noun.toLowerCase() : plural} found`
                  : ''}
            </p>
            {targets.error ? (
              <p className="state state-error" role="alert">
                {describeError(targets.error)}
              </p>
            ) : null}
            {targets.data?.length ? (
              <div className="choice-list">
                {targets.data.map((item) => (
                  <label className="check" key={item.id}>
                    <input
                      type="radio"
                      name={`${ids}-target`}
                      checked={matches(item)}
                      onChange={() => setPicked(item.attributes)}
                    />
                    <span>
                      {item.name}
                      {item.writable === false ? (
                        <span className="meta"> · this credential can only read it</span>
                      ) : null}
                    </span>
                  </label>
                ))}
              </div>
            ) : null}
            {picked && !targets.data?.some(matches) ? (
              <p className="meta">
                Selected:{' '}
                {[picked.owner ?? picked.namespace, picked.repository ?? picked.table]
                  .filter(Boolean)
                  .join(type === 'knowledge' ? '.' : '/')}
              </p>
            ) : null}
          </fieldset>
        ) : null}

        {type === 'knowledge' ? (
          <fieldset>
            <legend>Isolation</legend>
            {ISOLATION.map(([value, label, help]) => (
              <label className="check choice" key={value}>
                <input
                  type="radio"
                  name={`${ids}-isolation`}
                  checked={isolation === value}
                  onChange={() => setIsolation(value)}
                />
                <span>
                  {label}
                  <span className="meta"> · {help}</span>
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}

        {type === 'jira' ? (
          <>
            <h3>Projects</h3>
            <p className="meta">
              The projects come from this initiative&apos;s configuration. This shows which of them
              the connection&apos;s credential can reach.
            </p>
            {targets.error ? (
              <p className="state state-error" role="alert">
                {describeError(targets.error)}
              </p>
            ) : null}
            {profile.data && targets.data ? (
              <ul className="rows">
                {profile.data.jira_projects.map((key) => (
                  <li key={key}>
                    <code>{key}</code>
                    <span>
                      {targets.data.some((item) => item.id === key)
                        ? 'Reachable'
                        : 'Not reachable with this credential'}
                    </span>
                  </li>
                ))}
              </ul>
            ) : !targets.error ? (
              <p className="meta" role="status">
                Checking which projects are reachable…
              </p>
            ) : null}
          </>
        ) : null}
        {type === 'servicenow' ? (
          <p className="meta">
            Nothing more to choose: the scope comes from this initiative&apos;s configuration.
          </p>
        ) : null}

        {save.error ? (
          <div className="state state-error" role="alert">
            <p>
              {stale
                ? 'Someone else changed this assignment. Nothing was saved, and your choices are still shown here.'
                : describeError(save.error)}
            </p>
            {stale ? (
              <button type="button" onClick={() => void loadCurrent()}>
                Load the current assignment
              </button>
            ) : null}
            {stale && reloadFailed ? <p>Reloading failed. Try again.</p> : null}
          </div>
        ) : null}
        <div className="actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!ready || save.isPending}>
            {save.isPending ? 'Saving…' : 'Save assignment'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
