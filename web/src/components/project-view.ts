import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { Advertisement, InstallationMethod, Item, ProjectDetail, ProjectJob } from '../api/types';
import { useI18n } from '../i18n/i18n-context';

/** Job phases in which a job is still open: asked for, but not yet done and approved. */
export const OPEN_PHASES = new Set(['REQUESTED', 'PLANNED', 'IN_PROGRESS', 'WORK_DONE']);

/**
 * How a project's advertisements and jobs read: the title of each advertisement, its phase, its open job,
 * whether it is being removed. Loads the products and the installation methods (cached for a while).
 * Before the project is loaded, it reads as a project without advertisements.
 */
export function useProjectView(project: ProjectDetail | undefined) {
  const p = project ?? { jobs: [], advertisements: [] };
  const { label } = useI18n();
  const config = useConfig();
  const items = useQuery({ queryKey: ['items'], queryFn: () => api.get<Item[]>('/items'), staleTime: 10 * 60_000 });
  const methods = useQuery({ queryKey: ['methods', 'all'], queryFn: () => api.get<InstallationMethod[]>('/installation-methods'), staleTime: 10 * 60_000 });

  const jobPhase = (job: ProjectJob) => config.row('job-statuses', job.statusId)?.phase ?? '';
  const jobEffect = (job: ProjectJob) => config.row('job-types', job.typeId)?.effect;
  const adJobs = (ad: Advertisement) => p.jobs.filter((j) => j.advertisementId === ad.id);
  const openJob = (ad: Advertisement) => adJobs(ad).filter((j) => OPEN_PHASES.has(jobPhase(j))).at(-1);
  const beingRemoved = (ad: Advertisement) => adJobs(ad).some((j) => jobEffect(j) === 'REMOVE' && OPEN_PHASES.has(jobPhase(j)) && jobPhase(j) !== 'WORK_DONE');
  const adPhase = (ad: Advertisement) => config.row('advertisement-states', ad.stateId)?.phase;
  const adTitle = (ad: Advertisement | undefined) => {
    if (!ad) return '';
    const product = items.data?.find((i) => i.id === ad.productItemId)?.name;
    return [label(config.row('advertisement-types', ad.typeId)?.label), product].filter(Boolean).join(' · ');
  };
  const adTitleOf = (adId: string) => adTitle(p.advertisements.find((a) => a.id === adId));
  const methodOf = (ad: Advertisement) => methods.data?.find((m) => m.id === ad.methodId);
  const onSite = p.advertisements.filter((a) => !['CANCELLED', 'REMOVED'].includes(adPhase(a) ?? '')).length;

  return { items, jobPhase, openJob, beingRemoved, adPhase, adTitle, adTitleOf, methodOf, onSite };
}

export type ProjectView = ReturnType<typeof useProjectView>;

type I18n = ReturnType<typeof useI18n>;

/** When a job happens: the planned day once it is planned, otherwise its deadline. */
export function jobWhen(job: ProjectJob, phase: string, t: I18n['t'], date: I18n['date']) {
  if (job.plannedDate && phase !== 'REQUESTED') return t('jobs.plannedFor', { date: date(job.plannedDate) });
  return `${t('jobs.deadline')} ${date(job.deadline)}`;
}
