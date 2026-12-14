import { useConfig } from '../api/config';
import type { JobDetail } from '../api/types';
import { useI18n } from '../i18n/i18n-context';
import { stepsWithPhotos } from '../pages/job-steps';
import { StatusBadge } from './ui';
import { deviationText, deviations } from './used-materials';

/**
 * A job's event log, newest step first: each status change with who made it, when, the remark
 * and the photos taken during that step. Photos from before the first step come last.
 */
export function JobEventLog({
  job,
  onRemovePhoto,
}: {
  job: Pick<JobDetail, 'history' | 'photos' | 'statusId'> & { items?: JobDetail['items'] };
  onRemovePhoto?: (photo: JobDetail['photos'][number]) => void;
}) {
  const { t, label, date, time } = useI18n();
  const config = useConfig();
  const { steps, earlier } = stepsWithPhotos(job.history, job.photos);
  // The materials that differ from the plan, told at the last "done" step (the one the installer confirmed them with).
  const deviating = deviations(job.items ?? []);
  const phaseOf = (statusId: string | null) => (statusId ? config.row('job-statuses', statusId)?.phase : undefined);
  const doneStepId = deviating.length ? steps.find((h) => phaseOf(h.fromStatusId) === 'IN_PROGRESS' && phaseOf(h.toStatusId) === 'WORK_DONE')?.id : undefined;
  const photoList = (photos: JobDetail['photos']) =>
    photos.length > 0 && (
      <div className="photos">
        {photos.map((ph) => (
          <figure key={ph.id}>
            <a href={ph.url} target="_blank" rel="noreferrer">
              <img src={ph.url} alt={t('jobs.photoAlt', { date: date(ph.takenAt ?? ph.createdAt) })} loading="lazy" />
            </a>
            <figcaption className="muted small-text">
              {time(ph.takenAt ?? ph.createdAt)}
              {ph.uploadedByName && ` · ${ph.uploadedByName}`}
              {onRemovePhoto && (
                <button type="button" className="btn btn-link" onClick={() => onRemovePhoto(ph)}>
                  {t('common.remove')}
                </button>
              )}
            </figcaption>
          </figure>
        ))}
      </div>
    );
  if (steps.length === 0 && earlier.length === 0) {
    return <p className="muted small-text">{label(config.row('job-statuses', job.statusId)?.label)}</p>;
  }
  return (
    <>
      <ol className="plain event-log">
        {steps.map((h) => (
          <li key={h.id} className="event-step">
            <div className="event-head">
              <StatusBadge row={config.row('job-statuses', h.toStatusId)} />
              <strong className="event-who">{h.changedByName ?? t('jobs.bySystem')}</strong>
              <span className="muted small-text">
                {date(h.createdAt)} {time(h.createdAt)}
                {h.automatic ? ` · ${t('jobs.automatic')}` : ''}
              </span>
            </div>
            {h.comment && <div className="quote prewrap">“{h.comment}”</div>}
            {h.id === doneStepId && <p className="small-text event-deviation">{t('used.logDeviates', { list: deviating.map(deviationText).join(', ') })}</p>}
            {photoList(h.photos)}
          </li>
        ))}
      </ol>
      {photoList(earlier)}
    </>
  );
}
