import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { initiativePath } from '../../app/nav';
import { usePlatform } from '../../app/PlatformContext';
import { ErrorState, Loading } from '../../components/states';
import { Content } from '../artifacts/ArtifactPage';
import { useInitiative } from '../shell/InitiativeLayout';

/** The content of one artifact, read from the platform when it is first needed. */
export function ArtifactPreview({
  artifactId,
  workspaceId,
}: {
  artifactId: string;
  workspaceId: string;
}) {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  const query = useQuery({
    queryKey: [initiativeId, 'artifact', artifactId],
    queryFn: () => call('artifact.get', { initiative_id: initiativeId, artifact_id: artifactId }),
  });
  if (query.isPending) return <Loading label="Loading content…" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const { artifact } = query.data;
  return (
    <>
      <p>
        <Link to={initiativePath(initiativeId, 'workspaces', workspaceId, 'artifacts', artifactId)}>
          Open {artifact.title}
        </Link>
      </p>
      <Content initiativeId={initiativeId} artifact={artifact} />
    </>
  );
}
