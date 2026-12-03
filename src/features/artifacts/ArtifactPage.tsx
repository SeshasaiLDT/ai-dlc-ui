import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { formatTime } from '../../app/format';
import { initiativePath } from '../../app/nav';
import { usePlatform } from '../../app/PlatformContext';
import { TechnicalDetails } from '../../app/TechnicalDetails';
import { decodeText, DiffView, isTextual, TextView } from '../../components/SafeContent';
import { ErrorState, Loading } from '../../components/states';
import type { ArtifactRecord } from '../../platform/types';
import { SignOff } from '../approvals/SignOff';
import { useInitiative } from '../shell/InitiativeLayout';

const PROVENANCE = {
  verified: 'observed by the platform',
  reported: 'claimed by the publisher, not verified',
  unavailable: 'not recorded',
};

export function ArtifactPage() {
  const { initiativeId } = useInitiative();
  const { workspaceId = '', artifactId = '' } = useParams();
  const { call } = usePlatform();
  const request = { initiative_id: initiativeId, artifact_id: artifactId };
  const view = useQuery({
    queryKey: [initiativeId, 'artifact', artifactId],
    queryFn: () => call('artifact.get', request),
  });

  if (view.isPending) return <Loading label="Loading artifact…" />;
  if (view.error) return <ErrorState error={view.error} onRetry={() => void view.refetch()} />;
  const { artifact } = view.data;
  const artifactLink = (id: string) =>
    initiativePath(initiativeId, 'workspaces', workspaceId, 'artifacts', id);

  return (
    <>
      <p>
        <Link
          to={
            artifact.task_id
              ? initiativePath(initiativeId, 'workspaces', workspaceId, 'tasks', artifact.task_id)
              : initiativePath(initiativeId, 'workspaces', workspaceId)
          }
        >
          {artifact.task_id ? 'Back to task' : 'Back to workspace'}
        </Link>
      </p>
      <h1>{artifact.title}</h1>
      <Attribution artifact={artifact} />
      <h2>Content</h2>
      <Content initiativeId={initiativeId} artifact={artifact} />
      <SignOff view={view.data} />
      <Lineage initiativeId={initiativeId} artifactId={artifactId} link={artifactLink} />
      <TechnicalDetails>
        <p>
          Artifact <code>{artifact.artifact_id}</code> · {artifact.media_type} ·{' '}
          {artifact.size_bytes} bytes
        </p>
        <p>
          SHA-256 <code>{artifact.sha256}</code>
        </p>
      </TechnicalDetails>
    </>
  );
}

function Attribution({ artifact }: { artifact: ArtifactRecord }) {
  return (
    <>
      <h2>Source</h2>
      <dl className="facts">
        <dt>Kind</dt>
        <dd>{artifact.kind.replaceAll('_', ' ')}</dd>
        <dt>Published by</dt>
        <dd>
          {artifact.created_by}, {formatTime(artifact.created_at)}
        </dd>
        <dt>Produced by</dt>
        <dd>
          {artifact.producer.agent_id ?? 'Unknown'} ({PROVENANCE[artifact.producer.status]})
        </dd>
        <dt>Model</dt>
        <dd>
          {artifact.model.model_id ?? 'Unknown'} ({PROVENANCE[artifact.model.status]})
        </dd>
        <dt>Evidence cited</dt>
        <dd>
          {artifact.evidence.length ? (
            <ul>
              {artifact.evidence.map((item, index) => (
                <li key={index}>
                  {item.source_id}
                  {item.citation ? ` · ${item.citation}` : ''} ({PROVENANCE[item.status]})
                </li>
              ))}
            </ul>
          ) : (
            'None recorded'
          )}
        </dd>
      </dl>
    </>
  );
}

export function Content({
  initiativeId,
  artifact,
}: {
  initiativeId: string;
  artifact: ArtifactRecord;
}) {
  const { call } = usePlatform();
  const previewable = isTextual(artifact.media_type);
  const body = useQuery({
    queryKey: [initiativeId, 'artifact', artifact.artifact_id, 'body'],
    enabled: previewable,
    queryFn: () =>
      call('artifact.body', { initiative_id: initiativeId, artifact_id: artifact.artifact_id }),
  });
  if (!previewable) return <p>This file type is not previewed.</p>;
  if (body.isPending) return <Loading label="Loading content…" />;
  if (body.error) return <ErrorState error={body.error} onRetry={() => void body.refetch()} />;
  const decoded = decodeText(body.data.body_base64);
  return artifact.kind === 'diff' || /x-(diff|patch)/.test(body.data.media_type) ? (
    <DiffView patch={decoded} />
  ) : (
    <TextView text={decoded} label={artifact.title} />
  );
}

function Lineage({
  initiativeId,
  artifactId,
  link,
}: {
  initiativeId: string;
  artifactId: string;
  link: (id: string) => string;
}) {
  const { call } = usePlatform();
  const query = useQuery({
    queryKey: [initiativeId, 'artifact', artifactId, 'lineage'],
    queryFn: () =>
      call('artifact.lineage', { initiative_id: initiativeId, artifact_id: artifactId }),
  });
  if (!query.data) return null;
  const { ancestors, successors, withheld, truncated } = query.data;
  if (!ancestors.length && !successors.length && !withheld) return null;
  return (
    <>
      <h2>Related artifacts</h2>
      <ul>
        {ancestors.map(({ artifact }) => (
          <li key={artifact.artifact_id}>
            Based on <Link to={link(artifact.artifact_id)}>{artifact.title}</Link>
          </li>
        ))}
        {successors.map((edge) => (
          <li key={edge.artifact_id}>
            Followed by <Link to={link(edge.artifact_id)}>{edge.artifact_id}</Link> (
            {edge.relation.replaceAll('_', ' ')})
          </li>
        ))}
      </ul>
      {withheld ? <p className="meta">{withheld} related item(s) are not visible to you.</p> : null}
      {truncated ? <p className="meta">The list is truncated.</p> : null}
    </>
  );
}
