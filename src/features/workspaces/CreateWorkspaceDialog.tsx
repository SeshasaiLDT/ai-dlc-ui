import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { usePlatform } from '../../app/PlatformContext';
import { Dialog } from '../../components/Dialog';
import { describeError, PlatformError } from '../../platform/errors';
import type { Workspace } from '../../platform/types';

export function CreateWorkspaceDialog({
  initiativeId,
  onClose,
  onCreated,
}: {
  initiativeId: string;
  onClose: () => void;
  onCreated: (workspace: Workspace) => void;
}) {
  const { call } = usePlatform();
  const client = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<Workspace['visibility']>('private');
  const create = useMutation({
    mutationFn: () =>
      call('workspace.create', {
        initiative_id: initiativeId,
        name: name.trim(),
        description,
        visibility,
      }),
    onSettled: () => client.invalidateQueries({ queryKey: [initiativeId, 'workspaces'] }),
  });
  // Creation is not idempotent, and `isPending` is only current after a re-render.
  const locked = useRef(false);
  const unknown = create.error instanceof PlatformError && create.error.outcomeUnknown;

  return (
    <Dialog title="New workspace" onClose={onClose}>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (!name.trim() || locked.current) return;
          locked.current = true;
          create.mutate(undefined, {
            onSuccess: onCreated,
            onError: () => {
              locked.current = false;
            },
          });
        }}
      >
        <label htmlFor="ws-name">Name</label>
        <input
          id="ws-name"
          value={name}
          maxLength={120}
          required
          onChange={(event) => setName(event.target.value)}
        />
        <label htmlFor="ws-description">Description (optional)</label>
        <textarea
          id="ws-description"
          value={description}
          maxLength={2000}
          onChange={(event) => setDescription(event.target.value)}
        />
        <label htmlFor="ws-visibility">Who can see it</label>
        <select
          id="ws-visibility"
          value={visibility}
          onChange={(event) => setVisibility(event.target.value as Workspace['visibility'])}
        >
          <option value="private">Only me</option>
          <option value="initiative">Everyone in this initiative</option>
        </select>
        {create.error ? (
          <p className="state state-error" role="alert">
            {describeError(create.error)}
            {unknown ? ' Check the workspace list before trying again.' : ''}
          </p>
        ) : null}
        <div className="actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={create.isPending}>
            {create.isPending ? 'Creating…' : 'Create workspace'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
