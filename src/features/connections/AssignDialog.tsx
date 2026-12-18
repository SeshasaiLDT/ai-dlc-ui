import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { usePlatform, useSession } from '../../app/PlatformContext';
import { Dialog } from '../../components/Dialog';
import { describeError, PlatformError } from '../../platform/errors';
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
  connectionsKey,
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

/** A chosen target, with the connection it belongs to. It is only ever saved with that one. */
interface Choice {
  connectionId: string;
  /**
   * The connection revision the target was listed with. `null` for the target of the saved
   * assignment until that connection lists it again; if it does not, the choice is dropped.
   */
  revision: number | null;
  attributes: ConnectionTarget['attributes'];
}

/** A target can serve a resource only if it is the kind of thing that resource is. */
const fits = (type: string, attributes: ConnectionTarget['attributes']) =>
  type === 'git_repository'
    ? !!attributes.owner && !!attributes.repository
    : type === 'knowledge'
      ? !!attributes.table
      : false;
const same = (
  type: string,
  a: ConnectionTarget['attributes'],
  b: ConnectionTarget['attributes'],
) =>
  type === 'git_repository'
    ? a.owner === b.owner && a.repository === b.repository
    : a.table === b.table && (a.namespace ?? null) === (b.namespace ?? null);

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
  const [picked, setPicked] = useState<Choice | null>(
    current && current.connection_id === connectionId
      ? {
          connectionId,
          revision: null,
          attributes: Object.fromEntries(
            Object.entries(current.target).filter(([, value]) => typeof value === 'string'),
          ) as Record<string, string>,
        }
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
  const revision = connection?.revision ?? null;
  // One cache entry per connection and revision: an answer for another connection, however late
  // it arrives, lands in that connection's entry and never in what is shown for this one.
  const targets = useQuery({
    queryKey: [initiativeId, 'connection-targets', connectionId, revision, search],
    enabled: !!connection && type !== 'servicenow',
    queryFn: async () => {
      const answer = await call('connection.targets', {
        connection_id: connectionId,
        ...scope,
        ...(search ? { query: search } : {}),
      });
      if (answer.connection_id !== connectionId) throw new PlatformError(502, 'targets_mismatch');
      return answer;
    },
    // While a search is refined the previous results stay, but only those of this same
    // connection at this same revision. Switching connection shows nothing until it answers.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === connectionId && previousQuery.queryKey[3] === revision
        ? previous
        : undefined,
    staleTime: 30_000,
  });
  /** The targets on screen, all of them listed with `source.connection_revision`. */
  const source = connection && targets.data?.connection_id === connectionId ? targets.data : null;
  const listed = (source?.items ?? []).filter(
    (item) => !picksTarget || fits(type, item.attributes),
  );
  // The saved assignment's target is kept only if this connection, as it is now, still lists it.
  if (picked && picked.revision === null && source && !targets.isPlaceholderData) {
    const confirmed =
      picked.connectionId === source.connection_id &&
      listed.some((item) => same(type, item.attributes, picked.attributes));
    setPicked(confirmed ? { ...picked, revision: source.connection_revision } : null);
  }
  // A choice counts only for the connection it came from, at the revision it was listed with.
  const chosen =
    picked &&
    source &&
    picked.connectionId === connectionId &&
    picked.revision === source.connection_revision &&
    fits(type, picked.attributes)
      ? picked.attributes
      : null;
  const options = runtime.ext.options;
  const profile = useQuery({
    queryKey: [initiativeId, 'options'],
    enabled: type === 'jira' && !!options,
    queryFn: () => options!.get(token, { initiative_id: initiativeId }),
  });

  const matches = (target: ConnectionTarget) => !!chosen && same(type, target.attributes, chosen);
  const target = (): AssignmentTarget | null => {
    if (!picksTarget) return {};
    if (!chosen) return null;
    return type === 'git_repository'
      ? { owner: chosen.owner, repository: chosen.repository }
      : { table: chosen.table, namespace: chosen.namespace ?? null, isolation };
  };
  // What is sent is fixed when Save is pressed, so nothing chosen later can ride along.
  const submission = () => {
    const chosenTarget = target();
    if (!connection || connection.resource_type !== type || !chosenTarget) return null;
    if (picksTarget && (!source || targets.isFetching)) return null;
    return {
      initiative_id: initiativeId,
      connection_id: connection.connection_id,
      logical_resource_id: slot.logical_resource_id,
      access: chosenAccess,
      target: chosenTarget,
      connection_revision: source?.connection_revision ?? connection.revision,
      expected_revision: base?.revision ?? null,
    };
  };

  const save = useMutation({
    mutationFn: (request: NonNullable<ReturnType<typeof submission>>) =>
      call('connection.assign', request),
    onSuccess: onSaved,
    onSettled: () => {
      locked.current = false;
    },
  });
  const stale = hasCode(save.error, 'stale_assignment');
  const moved = hasCode(save.error, 'stale_connection');
  const [reloading, setReloading] = useState(false);
  /** Reads the connections and this connection's targets again. The choice has to be made anew. */
  const reloadTargets = async () => {
    setReloading(true);
    setPicked(null);
    save.reset();
    try {
      await client.invalidateQueries({ queryKey: connectionsKey(initiativeId) });
      await client.invalidateQueries({ queryKey: [initiativeId, 'connection-targets'] });
    } finally {
      setReloading(false);
    }
  };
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
  const loadingTargets = !!connection && type !== 'servicenow' && (targets.isFetching || reloading);
  const ready = !!submission() && !reloading && !stale && !moved;

  return (
    <Dialog title={title} onClose={onClose}>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          const request = submission();
          if (!ready || !request || locked.current) return;
          locked.current = true;
          save.mutate(request);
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
          value={connection ? connectionId : ''}
          onChange={(event) => {
            // The target chosen so far belongs to the connection being left.
            setConnectionId(event.target.value);
            setPicked(null);
            setQuery('');
            save.reset();
          }}
        >
          {connection ? null : (
            <option value="" disabled>
              Choose a connection
            </option>
          )}
          {candidates.map((item) => (
            <option key={item.connection_id} value={item.connection_id}>
              {item.display_name} ({item.provider_label}
              {item.status === 'enabled' ? '' : ', disabled'}
              {item.validation_required === true ? ', test required' : ''})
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
              {loadingTargets
                ? source
                  ? `Searching ${plural}…`
                  : `Loading ${plural} from ${connection?.display_name ?? 'the connection'}…`
                : source
                  ? `${listed.length} ${listed.length === 1 ? noun.toLowerCase() : plural} found`
                  : ''}
            </p>
            {targets.error && !loadingTargets ? (
              <div className="state state-error" role="alert">
                <p>
                  {hasCode(targets.error, 'stale_connection')
                    ? `This connection changed while its ${plural} were being listed, so the list was discarded.`
                    : describeError(targets.error)}
                </p>
                <button type="button" onClick={() => void reloadTargets()}>
                  Reload {plural}
                </button>
              </div>
            ) : null}
            {source && listed.length ? (
              <div className="choice-list">
                {listed.map((item) => (
                  <label className="check" key={item.id}>
                    <input
                      type="radio"
                      name={`${ids}-target`}
                      checked={matches(item)}
                      onChange={() =>
                        setPicked({
                          connectionId: source.connection_id,
                          revision: source.connection_revision,
                          attributes: item.attributes,
                        })
                      }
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
            {chosen && !listed.some(matches) ? (
              <p className="meta">
                Selected:{' '}
                {[chosen.owner ?? chosen.namespace, chosen.repository ?? chosen.table]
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
            {profile.data && source ? (
              <ul className="rows">
                {profile.data.jira_projects.map((key) => (
                  <li key={key}>
                    <code>{key}</code>
                    <span>
                      {source.items.some((item) => item.id === key)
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
                : moved
                  ? `This connection was changed after its ${plural} were listed, so nothing was saved. Reload the ${plural} and choose again.`
                  : describeError(save.error)}
            </p>
            {moved ? (
              <button type="button" onClick={() => void reloadTargets()}>
                Reload {plural}
              </button>
            ) : null}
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
