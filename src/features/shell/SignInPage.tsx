import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { usePlatform } from '../../app/PlatformContext';
import { safeReturnTo } from '../../auth/types';
import { Loading } from '../../components/states';

export function SignInPage() {
  const { runtime, state, signIn } = usePlatform();
  const [params] = useSearchParams();
  const returnTo = safeReturnTo(params.get('returnTo'));
  const [failed, setFailed] = useState(false);
  const [credential, setCredential] = useState('');
  const { auth } = runtime;

  if (state.status === 'loading') return <Loading label="Checking your session…" />;
  if (state.status === 'authenticated') return <Navigate to={returnTo} replace />;

  const start = (value?: string) => {
    setFailed(false);
    signIn({ returnTo, credential: value }).catch(() => setFailed(true));
  };

  return (
    <main className="signin" id="main">
      <h1>Sign in to AI-DLC</h1>
      {state.reason === 'expired' ? (
        <p className="notice" role="status">
          Your session expired. Sign in again to continue where you were.
        </p>
      ) : null}
      {failed || state.reason === 'failed' ? (
        <p className="state state-error" role="alert">
          Sign-in did not complete.
        </p>
      ) : null}
      {auth.kind === 'oidc' ? (
        <button type="button" className="primary" onClick={() => start()}>
          Continue with your organization
        </button>
      ) : null}
      {auth.kind === 'demo' ? (
        <>
          <p>Demo sign-in. These are fixture identities, not real accounts.</p>
          <ul className="choices">
            {auth.choices?.map((choice) => (
              <li key={choice.id}>
                <button type="button" onClick={() => start(choice.id)}>
                  {choice.label}
                </button>
                <span>{choice.description}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {auth.kind === 'dev-token' ? (
        <form
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            start(credential);
          }}
        >
          <label htmlFor="token">Development bearer token</label>
          <input
            id="token"
            type="password"
            autoComplete="off"
            value={credential}
            onChange={(event) => setCredential(event.target.value)}
          />
          <button type="submit" className="primary">
            Sign in
          </button>
        </form>
      ) : null}
      {auth.kind === 'unconfigured' ? (
        <div className="state state-unavailable">
          <p>
            <strong>Sign-in is not configured.</strong>
          </p>
          <p>
            Set <code>VITE_OIDC_AUTHORITY</code> and <code>VITE_OIDC_CLIENT_ID</code> for this
            deployment. See the README.
          </p>
        </div>
      ) : null}
    </main>
  );
}

export function SignInCallback() {
  const { completeSignIn } = usePlatform();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // the authorization code is single use
    started.current = true;
    completeSignIn().then(
      (returnTo) => navigate(returnTo, { replace: true }),
      () => setFailed(true),
    );
  }, [completeSignIn, navigate]);

  if (!failed) return <Loading label="Completing sign-in…" />;
  return (
    <main className="signin" id="main">
      <p className="state state-error" role="alert">
        Sign-in did not complete.
      </p>
      <a href="/signin">Try again</a>
    </main>
  );
}
