import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OutputView } from './OutputView';

const run = (build_profile_id: string, changes: object = {}) => ({
  kind: 'test',
  build_profile_id,
  status: 'passed',
  verified: true,
  ...changes,
});

function show(...validation: object[]) {
  render(<OutputView output={{ validation }} />);
  return within(screen.getByRole('list', { name: 'Build and test runs' })).getAllByRole('listitem');
}

const APPLIES = 'Applies to the final changes';

describe('which checks apply to the final changes', () => {
  it('separates a historical pass from a current one', () => {
    const [earlier, latest] = show(
      run('before-last-edit', { applies_to_final: false }),
      run('after-last-edit', { applies_to_final: true, status: 'failed' }),
    );
    expect(earlier).toHaveTextContent('Passed · recorded by the platform');
    expect(earlier).toHaveTextContent('Historical: does not apply to the final changes');
    expect(latest).toHaveTextContent('Failed · recorded by the platform');
    expect(within(latest).getByText(APPLIES)).toBeInTheDocument();
    expect(within(earlier).queryByText(APPLIES)).not.toBeInTheDocument();
  });

  it('shows unknown when an older result has no applicability', () => {
    const [legacy] = show(run('legacy'));
    expect(legacy).toHaveTextContent('Passed');
    expect(legacy).toHaveTextContent('Applicability to the final changes unknown');
    expect(within(legacy).queryByText(APPLIES)).not.toBeInTheDocument();
  });

  it('never presents an unverified record as validating the final changes', () => {
    const items = show(
      run('claims-final', { verified: false, applies_to_final: true }),
      run('no-flag', { verified: undefined, applies_to_final: true }),
      run('text-flag', { verified: 'true', applies_to_final: true }),
      run('stale', { verified: false, applies_to_final: false }),
      run('legacy', { verified: false }),
    );
    for (const item of items) {
      expect(item).toHaveTextContent('not verified');
      expect(within(item).queryByText(APPLIES)).not.toBeInTheDocument();
    }
    expect(items[0]).toHaveTextContent('does not validate the final changes');
  });
});
