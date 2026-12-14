import type { MouseEvent, ReactNode } from 'react';
import { Link } from 'react-router';
import { useDetailLinks } from './detail-links';

type Props = { id: string; children: ReactNode; className?: string; title?: string };

/** A plain left click, without Ctrl, Cmd, Shift or Alt: the one a panel may take over. */
const plainClick = (e: MouseEvent) => e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && !e.defaultPrevented;

function DetailLink({ to, open, ...props }: Omit<Props, 'id'> & { to: string; open?: () => void }) {
  return (
    <Link
      to={to}
      {...props}
      onClick={(e) => {
        if (open && plainClick(e)) {
          e.preventDefault();
          open();
        }
      }}
    />
  );
}

/**
 * A link to a job: a real link to /jobs/:id (Ctrl/Cmd or the middle button open it in a new tab),
 * which in the planner opens the job in the side panel on a plain click.
 */
export function JobLink({ id, ...props }: Props) {
  const links = useDetailLinks();
  return <DetailLink to={`/jobs/${id}`} open={links ? () => links.openJob(id) : undefined} {...props} />;
}

/** A link to a project, as {@link JobLink}. */
export function ProjectLink({ id, ...props }: Props) {
  const links = useDetailLinks();
  return <DetailLink to={`/projects/${id}`} open={links ? () => links.openProject(id) : undefined} {...props} />;
}
