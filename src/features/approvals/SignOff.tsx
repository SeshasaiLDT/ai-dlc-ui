import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { formatTime } from '../../app/format';
import { usePlatform } from '../../app/PlatformContext';
import { ConfirmDialog } from '../../components/Dialog';
import { describeError } from '../../platform/errors';
import type { ArtifactView } from '../../platform/types';
import { useInitiative } from '../shell/InitiativeLayout';
import { AuditRecords } from './AuditRecords';

/** The platform's write-once human sign-off of an artifact's exact content. */
export function SignOff({ view }: { view: ArtifactView }) {
  const { initiativeId, access } = useInitiative();
  const { call } = usePlatform();
  const client = useQueryClient();
  const { artifact, approval } = view;
  const [open, setOpen] = useState(false);
  const approve = useMutation({
    mutationFn: () =>
      call('artifact.approve', {
        initiative_id: initiativeId,
        artifact_id: artifact.artifact_id,
      }),
    // The recorded decision shown is always the one read back from the platform.
    onSettled: () => client.invalidateQueries({ queryKey: [initiativeId] }),
  });

  return (
    <section aria-labelledby="signoff">
      <h2 id="signoff">Human sign-off</h2>
      {approval ? (
        <p data-testid="signoff-record">
          Approved by {approval.approved_by} on {formatTime(approval.approved_at)} for content{' '}
          <code>{approval.sha256.slice(0, 12)}</code>.
        </p>
      ) : (
        <>
          <p>
            Not signed off. Approval records your decision on this exact content. The platform
            allows it only for approvers who did not publish it. Rejecting an artifact is not
            supported yet.
          </p>
          <button
            type="button"
            onClick={() => {
              approve.reset();
              setOpen(true);
            }}
          >
            Approve this content
          </button>
        </>
      )}
      {open ? (
        <ConfirmDialog
          title={`Approve “${artifact.title}”?`}
          confirmLabel="Record approval"
          busy={approve.isPending}
          error={approve.error ? describeError(approve.error) : null}
          onClose={() => setOpen(false)}
          onConfirm={() => approve.mutate(undefined, { onSuccess: () => setOpen(false) })}
        >
          <p>The approval is permanent and applies only to the content shown.</p>
        </ConfirmDialog>
      ) : null}
      {approval && access.admin ? (
        <AuditRecords
          initiativeId={initiativeId}
          targetType="artifact"
          targetId={artifact.artifact_id}
        />
      ) : null}
    </section>
  );
}
