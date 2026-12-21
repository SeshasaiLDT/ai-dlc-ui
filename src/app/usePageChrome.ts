import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';

const TITLES: [RegExp, string][] = [
  [/\/tasks\/[^/]+$/, 'Task'],
  [/\/artifacts\/[^/]+$/, 'Artifact'],
  [/\/workspaces\/[^/]+$/, 'Workspace'],
  [/\/workspaces$/, 'Workspaces'],
  [/\/chat$/, 'New chat'],
  [/\/chat\/[^/]+\/[^/]+$/, 'Conversation'],
  [/\/tasks$/, 'Task history'],
  [/\/approvals$/, 'Approvals'],
  [/\/admin\/audit$/, 'Audit history'],
  [/\/admin\/connections$/, 'Connections'],
  [/\/admin\/models$/, 'Models'],
  [/\/admin\/onboard$/, 'Onboard initiative'],
  [/^\/admin\/initiatives\/new$/, 'Create initiative'],
  [/^\/admin\/initiatives\/[^/]+$/, 'Edit initiative'],
  [/^\/admin\/initiatives$/, 'Manage initiatives'],
  [/\/admin$/, 'Configuration'],
  [/^\/initiatives$/, 'Choose an initiative'],
  [/^\/signin/, 'Sign in'],
];

/**
 * A client-side navigation does not announce itself. Name the page in the document title and move
 * focus to the new content, as a full page load would.
 */
export function usePageChrome() {
  const { pathname } = useLocation();
  const previous = useRef(pathname);
  useEffect(() => {
    const title = TITLES.find(([pattern]) => pattern.test(pathname))?.[1];
    document.title = title ? `${title} · AI-DLC` : 'AI-DLC';
    if (previous.current !== pathname) {
      previous.current = pathname;
      document.getElementById('main')?.focus();
    }
  }, [pathname]);
}
