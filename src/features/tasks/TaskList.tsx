import { Link } from 'react-router';
import { formatTime } from '../../app/format';
import { initiativePath } from '../../app/nav';
import { EmptyState } from '../../components/states';
import { StatusBadge } from '../../components/StatusBadge';
import type { TaskRecord } from '../../platform/types';
import { taskStatus } from './status';

export function TaskList({ initiativeId, tasks }: { initiativeId: string; tasks: TaskRecord[] }) {
  if (!tasks.length) return <EmptyState title="No tasks yet." />;
  return (
    <ul className="rows">
      {[...tasks]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((task) => (
          <li key={task.task_id}>
            <Link
              to={initiativePath(
                initiativeId,
                'workspaces',
                task.workspace_id,
                'tasks',
                task.task_id,
              )}
            >
              {task.title}
            </Link>
            <StatusBadge {...taskStatus(task)} />
            <span className="meta">{formatTime(task.created_at)}</span>
          </li>
        ))}
    </ul>
  );
}
