import type { ReactNode } from 'react';
import { useConfig } from '../api/config';
import type { JobDetail } from '../api/types';
import { formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';
import { CommentsLog } from './CommentsLog';
import { CallButtons } from './Contacts';
import { ProjectLink } from './DetailLink';
import { JobEventLog } from './JobEventLog';
import { StatusBadge } from './ui';
import { BillboardPicture } from './Billboard';
import { deviations, formatQuantity } from './used-materials';

type Photo = JobDetail['photos'][number];

/** A job's head: its status, when, its type as the title and its address; `children` come under it (navigation, calls). */
export function JobHead({ job, heading: Heading = 'h1', children }: { job: JobDetail; heading?: 'h1' | 'h2'; children?: ReactNode }) {
  const { t, label, date } = useI18n();
  const config = useConfig();
  return (
    <header className="job-head">
      <div className="job-meta">
        <StatusBadge row={config.row('job-statuses', job.statusId)} />
        <span className="muted small">
          {job.plannedDate && `${t('jobs.plannedFor', { date: date(job.plannedDate) })} · `}
          {t('jobs.deadline')} {date(job.deadline)} · {t('jobs.minutes', { n: job.estimatedMinutes })}
        </span>
      </div>
      <Heading>{label(config.row('job-types', job.typeId)?.label)}</Heading>
      <p className="job-address">{formatAddress(job.address)}</p>
      {children}
    </header>
  );
}

/** What the job is about: the kind of advertisement, and the description. */
export function JobSign({ job }: { job: JobDetail }) {
  const { t, label } = useI18n();
  const config = useConfig();
  return (
    <div className="job-section">
      <h2>{t('job.sign')}</h2>
      <p>{label(config.row('advertisement-types', job.advertisementTypeId)?.label)}</p>
      {job.description && (
        <p className="job-note prewrap">
          {t('jobs.description')}: “{job.description}”
        </p>
      )}
    </div>
  );
}

/**
 * What to take along and what to bring back. Once the installer confirmed what they used, a table
 * of the plan beside what was used, the differences marked.
 */
export function JobMaterials({ job }: { job: JobDetail }) {
  const { t } = useI18n();
  const out = job.items.filter((i) => i.direction === 'OUT' && i.quantity > 0);
  const back = job.items.filter((i) => i.direction === 'IN' && i.quantity > 0);
  const itemList = (items: JobDetail['items']) => items.map((i) => `${i.quantity}× ${i.name}${i.kind === 'TOOL' ? ` ${t('jobs.tool')}` : ''}`).join(', ');
  if (job.items.some((i) => i.usedQuantity != null)) return <UsedMaterialsTable job={job} />;
  return (
    <div className="job-section">
      <h2>{t('jobs.materials')}</h2>
      {out.length > 0 && (
        <p>
          {t('jobs.bring')}: <strong>{itemList(out)}</strong>
        </p>
      )}
      {back.length > 0 && (
        <p>
          {t('jobs.bringBack')}: <strong>{itemList(back)}</strong>
        </p>
      )}
      {job.items.length === 0 && <p className="muted">{t('job.toolsOnly')}</p>}
      <JobBillboards job={job} />
    </div>
  );
}

/** The pictures of the job's billboards, so the installer knows which board to take or fetch. */
export function JobBillboards({ job }: { job: JobDetail }) {
  const { t } = useI18n();
  const boards = job.items.filter((i) => i.isBillboard && i.quantity > 0);
  if (boards.length === 0) return null;
  return (
    <ul className="billboard-list">
      {boards.map((b) => (
        <li key={`${b.itemId}-${b.direction}`}>
          <BillboardPicture billboard={{ name: b.name, pictureUrl: b.pictureUrl ?? null }} size="large" />
          <span className="small">{t(b.direction === 'OUT' ? 'myDay.billboards.place' : 'myDay.billboards.takeBack', { n: b.quantity, name: b.name })}</span>
        </li>
      ))}
    </ul>
  );
}

/** The plan beside what the installer confirmed, per direction; a line that differs is marked. Tools were not confirmed. */
function UsedMaterialsTable({ job }: { job: JobDetail }) {
  const { t } = useI18n();
  const deviating = deviations(job.items).length > 0;
  const group = (direction: 'OUT' | 'IN', title: string) => {
    const lines = job.items.filter((i) => i.direction === direction);
    if (lines.length === 0) return null;
    return (
      <>
        <tr className="table-group">
          <th colSpan={3} scope="colgroup">
            {title}
          </th>
        </tr>
        {lines.map((i) => {
          const differs = i.usedQuantity != null && i.usedQuantity !== i.quantity;
          return (
            <tr key={`${i.itemId}:${i.direction}`} className={differs ? 'deviates' : undefined}>
              <td>
                {i.name}
                {i.kind === 'TOOL' && <span className="muted"> {t('jobs.tool')}</span>}
                {i.quantity === 0 && <span className="muted small-text"> · {t('used.added')}</span>}
              </td>
              <td className="num">{formatQuantity(i.quantity)}</td>
              <td className="num">
                {i.usedQuantity == null ? '—' : formatQuantity(i.usedQuantity)}
                {differs && (
                  <span className="used-flag" role="img" aria-label={t('used.deviates')} title={t('used.deviates')}>
                    {' '}
                    ⚠
                  </span>
                )}
              </td>
            </tr>
          );
        })}
      </>
    );
  };
  return (
    <div className="job-section">
      <h2>
        {t('jobs.materials')} {deviating && <span className="badge badge-warning">{t('used.deviates')}</span>}
      </h2>
      <table className="table compact used-table">
        <thead>
          <tr>
            <th scope="col">{t('used.material')}</th>
            <th scope="col" className="num">
              {t('used.planned')}
            </th>
            <th scope="col" className="num">
              {t('used.used')}
            </th>
          </tr>
        </thead>
        <tbody>
          {group('OUT', t('used.out'))}
          {group('IN', t('used.in'))}
        </tbody>
      </table>
    </div>
  );
}

/** The photos of a job, each opening full size; with `onRemove`, a remove button on those `canRemove` allows. `children` come last (an add button). */
export function JobPhotos({ photos, canRemove, onRemove, children }: { photos: Photo[]; canRemove?: (photo: Photo) => boolean; onRemove?: (photo: Photo) => void; children?: ReactNode }) {
  const { t, date, time } = useI18n();
  return (
    <div className="job-photos">
      {photos.map((p) => (
        <figure key={p.id}>
          <a href={p.url} target="_blank" rel="noreferrer">
            <img src={p.url} alt={t('jobs.photoAlt', { date: date(p.takenAt ?? p.createdAt) })} loading="lazy" />
          </a>
          <figcaption>
            {time(p.takenAt ?? p.createdAt)}
            {onRemove && canRemove?.(p) && (
              <button type="button" className="btn btn-link" onClick={() => onRemove(p)}>
                {t('common.remove')}
              </button>
            )}
          </figcaption>
        </figure>
      ))}
      {children}
    </div>
  );
}

/** The event log: every step with who did it, the remark and the photos of that step. */
export function JobHistory({ job }: { job: JobDetail }) {
  const { t } = useI18n();
  return (
    <div className="job-section">
      <h2>{t('jobs.history')}</h2>
      <JobEventLog job={job} />
    </div>
  );
}

/**
 * A job at a glance, for the side panel of the planner: the head with the project and the call buttons,
 * the sign, the materials, the photos, the event log and the comments. Changing its status stays on the full page.
 */
export function JobSummary({ job }: { job: JobDetail }) {
  const { t } = useI18n();
  return (
    <div className="job-summary">
      <JobHead job={job} heading="h2">
        <p className="small-text">
          <ProjectLink id={job.projectId}>🏠 {t('plan.stop.openProject')}</ProjectLink>
        </p>
        <CallButtons contacts={job.contacts} />
      </JobHead>
      <JobSign job={job} />
      <JobMaterials job={job} />
      <div className="job-section">
        <h2>{t('jobs.photos')}</h2>
        <JobPhotos photos={job.photos} />
        {job.photos.length === 0 && <p className="muted">{t('jobs.noPhotos')}</p>}
      </div>
      <JobHistory job={job} />
      <div className="job-section">
        <CommentsLog target={{ kind: 'job', id: job.id }} />
      </div>
    </div>
  );
}
