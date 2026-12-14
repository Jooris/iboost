import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import type { Company, JobDetail, ProjectDetail } from '../api/types';
import { useAuth } from '../auth/auth-context';
import { formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';
import { DetailLinksContext, useDetailLinks } from './detail-links';
import { JobSummary } from './JobSummary';
import { ProjectSummary } from './ProjectSummary';
import { Button, ErrorMessage, Loading } from './ui';

type Props = {
  /** The job to show; it wins over the project, which is then where "Back to project" goes. */
  jobId: string | null;
  projectId: string | null;
  onClose: () => void;
  /** Back from the job to the project it was opened from. */
  onBackToProject: () => void;
  /** A job opened from the project panel (so the job panel can go back to it). */
  onOpenJobFromProject: (jobId: string) => void;
};

/**
 * A job or a project in a wide panel on the right of the planner, from GET /jobs/:id or GET /projects/:id:
 * what is needed to plan, without leaving the planning. The actions on it stay on the full page ("Open in full").
 */
export function DetailPanel({ jobId, projectId, onClose, onBackToProject, onOpenJobFromProject }: Props) {
  const { t } = useI18n();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const full = jobId ? `/jobs/${jobId}` : `/projects/${projectId}`;
  return (
    <aside className="stop-panel detail-panel" aria-label={jobId ? t('panel.job') : t('panel.project')}>
      <div className="detail-panel-bar">
        {jobId && projectId && (
          <Button variant="ghost" className="small" onClick={onBackToProject}>
            ← {t('panel.backToProject')}
          </Button>
        )}
        <span className="detail-panel-spacer" />
        <Link to={full} className="btn btn-secondary small">
          {t('panel.openFull')} ↗
        </Link>
        <Button variant="ghost" className="small" onClick={onClose} aria-label={t('plan.close')}>
          ✕
        </Button>
      </div>
      {jobId ? <JobPanel id={jobId} /> : projectId && <ProjectPanel id={projectId} onOpenJob={onOpenJobFromProject} />}
    </aside>
  );
}

function JobPanel({ id }: { id: string }) {
  const job = useQuery({ queryKey: ['job', id], queryFn: () => api.get<JobDetail>(`/jobs/${id}`) });
  if (job.isPending) return <Loading />;
  if (job.error) return <ErrorMessage error={job.error} />;
  return <JobSummary job={job.data} />;
}

function ProjectPanel({ id, onOpenJob }: { id: string; onOpenJob: (jobId: string) => void }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const project = useQuery({ queryKey: ['project', id], queryFn: () => api.get<ProjectDetail>(`/projects/${id}`) });
  const companyId = project.data?.immoCompanyId;
  // The customer's name; installers may not read companies.
  const company = useQuery({
    queryKey: ['company', companyId],
    queryFn: () => api.get<Company>(`/immo-companies/${companyId}`),
    enabled: !!companyId && !!user && user.role !== 'INSTALLER',
    staleTime: 10 * 60_000,
  });
  // A job link in the project opens the job with a way back to this project; a project link stays as it is.
  const outer = useDetailLinks();
  const links = useMemo(() => ({ openJob: onOpenJob, openProject: outer?.openProject ?? (() => {}) }), [onOpenJob, outer]);

  if (project.isPending) return <Loading />;
  if (project.error) return <ErrorMessage error={project.error} />;
  return (
    <DetailLinksContext.Provider value={links}>
      <div>
        <span className="muted small-text">{t('panel.project')}</span>
        <h2>{formatAddress(project.data)}</h2>
      </div>
      <ProjectSummary project={project.data} customer={company.data?.name} />
    </DetailLinksContext.Provider>
  );
}
