import { useQueries, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { initiativePath } from '../../app/nav';
import { usePlatform, useSession } from '../../app/PlatformContext';
import { EmptyState, ErrorState, FixtureTag, Loading, Unavailable } from '../../components/states';
import { describeError, PlatformError } from '../../platform/errors';
import type { InitiativeSummary } from '../../platform/extensions';
import { AppHeader } from '../shell/AppHeader';

export function InitiativesPage() {
  const { runtime } = usePlatform();
  return (
    <div className="app">
      <AppHeader />
      <main id="main" tabIndex={-1}>
        <h1>Choose an initiative</h1>
        {runtime.ext.initiatives ? <Directory /> : <VerifiedById />}
      </main>
    </div>
  );
}

function Directory() {
  const { runtime } = usePlatform();
  const { token, subject } = useSession();
  const query = useQuery({
    queryKey: ['initiatives', subject],
    queryFn: () => runtime.ext.initiatives!.list(token),
  });
  if (query.isPending) return <Loading label="Loading your initiatives…" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data.length) return <EmptyState title="You are not a member of any initiative." />;
  return (
    <>
      {runtime.mode === 'demo' ? <FixtureTag /> : null}
      <Cards initiatives={query.data} />
    </>
  );
}

function Cards({ initiatives }: { initiatives: InitiativeSummary[] }) {
  return (
    <ul className="cards">
      {initiatives.map((item) => (
        <li key={item.initiative_id}>
          <h2>
            <Link to={initiativePath(item.initiative_id, 'workspaces')}>{item.name}</Link>
          </h2>
          <p>{item.description}</p>
        </li>
      ))}
    </ul>
  );
}

/**
 * The platform cannot list a caller's initiatives yet. Users name one, and it is shown only after
 * the platform answers an initiative-scoped request for them. Nothing is trusted from storage:
 * remembered IDs are checked again every time.
 */
function VerifiedById() {
  const { call } = usePlatform();
  const { subject } = useSession();
  const navigate = useNavigate();
  const key = `aidlc.initiatives.${subject}`;
  const [remembered] = useState<string[]>(
    () => JSON.parse(localStorage.getItem(key) ?? '[]') as string[],
  );
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const check = (id: string) => call('workspace.list', { initiative_id: id, limit: 1 });
  const results = useQueries({
    queries: remembered.map((id) => ({ queryKey: [id, 'membership'], queryFn: () => check(id) })),
  });
  const verified = remembered.filter((_, index) => results[index].isSuccess);

  const open = async (event: FormEvent) => {
    event.preventDefault();
    const id = value.trim();
    if (!id) return;
    setBusy(true);
    setProblem(null);
    try {
      await check(id);
      localStorage.setItem(key, JSON.stringify([...new Set([id, ...remembered])].slice(0, 20)));
      navigate(initiativePath(id, 'workspaces'));
    } catch (error) {
      setBusy(false);
      setProblem(
        error instanceof PlatformError && (error.status === 403 || error.status === 400)
          ? 'The platform did not authorize that initiative for your account.'
          : describeError(error),
      );
    }
  };

  return (
    <>
      <Unavailable
        title="Listing your initiatives"
        dependency="an initiative.list operation filtered by membership"
      />
      {verified.length ? (
        <>
          <h2>Recently opened</h2>
          <Cards
            initiatives={verified.map((id) => ({ initiative_id: id, name: id, description: '' }))}
          />
        </>
      ) : null}
      <form onSubmit={(event) => void open(event)}>
        <label htmlFor="initiative-id">Initiative ID</label>
        <input
          id="initiative-id"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          required
        />
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Checking…' : 'Open initiative'}
        </button>
        {problem ? (
          <p className="state state-error" role="alert">
            {problem}
          </p>
        ) : null}
      </form>
    </>
  );
}
