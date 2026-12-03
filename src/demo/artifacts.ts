/** Fixture artifacts following the platform's record, body and lineage shapes. */
import type { ArtifactRecord, ArtifactView } from '../platform/types';
import { visibleWorkspace, type Context, type Handler } from './access';
import type { DemoState, StoredArtifact } from './store';
import { fail, nextId, now } from './store';

export const toBase64 = (value: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(value)));

export function seedArtifact(
  fields: Pick<ArtifactRecord, 'artifact_id' | 'task_id' | 'kind' | 'title' | 'media_type'> & {
    content: string;
    createdBy?: string;
  },
): StoredArtifact {
  const { content, createdBy = 'dana', ...rest } = fields;
  return {
    content,
    approval: null,
    record: {
      ...rest,
      initiative_id: 'atlas-travel',
      workspace_id: 'ws-release',
      sensitivity: 'standard',
      sha256: 'b'.repeat(64),
      size_bytes: content.length,
      producer: { status: 'reported', agent_id: 'demo-fixture', capability: null },
      model: { status: 'unavailable', model_id: null },
      evidence: [{ status: 'reported', source_id: 'atlas-travel-api', citation: 'app/sharing.py' }],
      predecessors: [],
      created_by: createdBy,
      created_at: '2026-12-01T09:30:00.000Z',
    },
  };
}

export function publishReport(state: DemoState, task: { task_id: string; title: string }) {
  const artifact = seedArtifact({
    artifact_id: nextId(state, 'artifact'),
    task_id: task.task_id,
    kind: 'report',
    title: `Report: ${task.title}`.slice(0, 200),
    media_type: 'text/plain',
    content: `Demo fixture report for "${task.title}".\nNo real analysis was performed.`,
  });
  artifact.record.created_at = now();
  return artifact;
}

export function findArtifact(context: Context, artifactId: string): StoredArtifact {
  const found = context.state.artifacts.find(
    (item) =>
      item.record.artifact_id === artifactId && item.record.initiative_id === context.initiativeId,
  );
  if (!found) return fail(404, 'artifact_not_found');
  // Reviewers may reach what they must approve; everyone else needs the workspace.
  if (!context.grant.approver) visibleWorkspace(context, found.record.workspace_id);
  return found;
}

export const artifactView = (item: StoredArtifact): ArtifactView => ({
  artifact: item.record,
  approval: item.approval,
});

const links = (items: StoredArtifact[]) => ({
  items: items.map(({ record }) => ({
    artifact_id: record.artifact_id,
    workspace_id: record.workspace_id,
    task_id: record.task_id,
    kind: record.kind,
    created_at: record.created_at,
    sensitivity: record.sensitivity,
  })),
  next_cursor: null,
});

export const artifactOperations: Record<string, Handler> = {
  'artifact.list': (context, request) => {
    visibleWorkspace(context, request.workspace_id);
    return links(
      context.state.artifacts.filter((i) => i.record.workspace_id === request.workspace_id),
    );
  },
  'artifact.list_task': (context, request) => {
    visibleWorkspace(context, request.workspace_id);
    return links(context.state.artifacts.filter((i) => i.record.task_id === request.task_id));
  },
  'artifact.get': (context, request) => artifactView(findArtifact(context, request.artifact_id)),
  'artifact.body': (context, request) => {
    const { record, content } = findArtifact(context, request.artifact_id);
    return {
      artifact_id: record.artifact_id,
      media_type: record.media_type,
      sha256: record.sha256,
      size_bytes: record.size_bytes,
      body_base64: toBase64(content),
    };
  },
  'artifact.lineage': (context, request) => {
    const item = findArtifact(context, request.artifact_id);
    return {
      artifact: artifactView(item),
      ancestors: item.record.predecessors.map((p) =>
        artifactView(findArtifact(context, p.artifact_id)),
      ),
      successors: [],
      withheld: 0,
      truncated: false,
    };
  },
};
