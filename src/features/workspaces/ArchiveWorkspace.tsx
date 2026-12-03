import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { usePlatform } from '../../app/PlatformContext';
import { useCurrentWorkspace } from '../../app/workspaceContext';
import { ConfirmDialog } from '../../components/Dialog';
import { describeError } from '../../platform/errors';
import type { Workspace } from '../../platform/types';

export function ArchiveWorkspace({ workspace }: { workspace: Workspace }) {
  const { call } = usePlatform();
  const client = useQueryClient();
  const [current, setCurrent] = useCurrentWorkspace(workspace.initiative_id);
  const [open, setOpen] = useState(false);
  const archive = useMutation({
    mutationFn: () =>
      call('workspace.archive', {
        initiative_id: workspace.initiative_id,
        workspace_id: workspace.workspace_id,
        expected_revision: workspace.revision,
      }),
    onSuccess: () => {
      if (current?.id === workspace.workspace_id) setCurrent(null);
    },
    // Whatever happened, show what the platform now has.
    onSettled: () => client.invalidateQueries({ queryKey: [workspace.initiative_id] }),
  });
  return (
    <>
      <button
        type="button"
        aria-label={`Archive ${workspace.name}`}
        onClick={() => {
          archive.reset();
          setOpen(true);
        }}
      >
        Archive
      </button>
      {open ? (
        <ConfirmDialog
          title={`Archive ${workspace.name}?`}
          confirmLabel="Archive workspace"
          busy={archive.isPending}
          error={archive.error ? describeError(archive.error) : null}
          onClose={() => setOpen(false)}
          onConfirm={() => archive.mutate(undefined, { onSuccess: () => setOpen(false) })}
        >
          <p>It becomes read-only. Its tasks and results stay available.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
