import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { JobDetail, NextStatus } from '../api/types';
import { useUser } from '../auth/auth-context';
import { isOffice } from '../auth/roles';
import { navigationUrl, wazeUrl } from '../components/map';
import { CommentsLog } from '../components/CommentsLog';
import { CallButtons } from '../components/Contacts';
import { JobEventLog } from '../components/JobEventLog';
import { MapView } from '../components/MapView';
import { PriceBreakdown } from '../components/JobPriceView';
import { Button, Dialog, ErrorMessage, Field, Loading, StatusBadge } from '../components/ui';
import { formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';

export function JobPage() {
  const { id = '' } = useParams();
  const { t, label, date, time } = useI18n();
  const user = useUser();
  const config = useConfig();
  const queryClient = useQueryClient();
  const job = useQuery({ queryKey: ['job', id], queryFn: () => api.get<JobDetail>(`/jobs/${id}`) });
  const next = useQuery({ queryKey: ['job', id, 'next'], queryFn: () => api.get<NextStatus[]>(`/jobs/${id}/next-statuses`) });
  const [choice, setChoice] = useState<NextStatus | null>(null);
  const [comment, setComment] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['job', id] });
    queryClient.invalidateQueries({ queryKey: ['day-plans'] });
    queryClient.invalidateQueries({ queryKey: ['jobs'] });
    queryClient.invalidateQueries({ queryKey: ['project'] });
  };
  const change = useMutation({
    mutationFn: (s: { toStatusId: string; comment?: string }) =>
      api.post(`/jobs/${id}/status`, { ...s, expectedFromStatusId: job.data?.statusId }),
    onSuccess: () => {
      setChoice(null);
      setComment('');
      refresh();
    },
  });
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      for (const file of files) {
        const form = new FormData();
        form.set('takenAt', new Date(file.lastModified || Date.now()).toISOString());
        const position = await currentPosition();
        if (position) {
          form.set('lat', String(position.lat));
          form.set('lng', String(position.lng));
        }
        form.set('photo', file);
        await api.upload(`/jobs/${id}/photos`, form);
      }
    },
    onSettled: refresh,
  });
  const removePhoto = useMutation({ mutationFn: (url: string) => api.delete(url.replace(/^\/api/, '')), onSuccess: refresh });

  if (job.isPending) return <Loading />;
  if (job.error) return <ErrorMessage error={job.error} />;
  const j = job.data;
  const installer = user.role === 'INSTALLER';
  const canAddPhotos = (installer && j.phase === 'IN_PROGRESS') || (isOffice(user.role) && j.phase !== 'INVOICED' && j.phase !== 'CANCELLED');
  const missingPhoto = (s: NextStatus) => s.requiresPhoto && j.photos.length === 0;
  const out = j.items.filter((i) => i.direction === 'OUT');
  const back = j.items.filter((i) => i.direction === 'IN');

  /** What a move is called on the installer's screen: start, done, can't finish; any other move by its status. */
  const kindOf = (s: NextStatus): 'start' | 'done' | 'cannotFinish' | null => {
    const to = config.row('job-statuses', s.toStatusId)?.phase;
    if (j.phase === 'PLANNED' && to === 'IN_PROGRESS') return 'start';
    if (j.phase === 'IN_PROGRESS' && to === 'WORK_DONE') return 'done';
    if (j.phase === 'IN_PROGRESS' && (to === 'PLANNED' || to === 'REQUESTED')) return 'cannotFinish';
    return null;
  };
  const nameOf = (s: NextStatus) => {
    const kind = kindOf(s);
    return kind ? t(`job.${kind}`) : t('jobs.moveTo', { status: label(config.row('job-statuses', s.toStatusId)?.label) });
  };
  const variantOf = (s: NextStatus) => {
    const kind = kindOf(s);
    if (kind === 'start' || kind === 'done') return 'primary';
    if (kind === 'cannotFinish') return 'secondary';
    const to = config.row('job-statuses', s.toStatusId);
    return to?.phase === 'CANCELLED' || (to?.phase === 'REQUESTED' && j.phase !== 'PLANNED') ? 'secondary' : 'primary';
  };

  const choose = (s: NextStatus) => {
    if (s.requiresComment) setChoice(s);
    else change.mutate({ toStatusId: s.toStatusId });
  };
  const itemList = (items: typeof j.items) => items.map((i) => `${i.quantity}× ${i.name}${i.kind === 'TOOL' ? ` ${t('jobs.tool')}` : ''}`).join(', ');

  return (
    <section className="job-page">
      {installer ? (
        <Link to="/my-day" className="back">
          ‹ {t('nav.myDay')}
        </Link>
      ) : (
        <Link to={`/projects/${j.projectId}`} className="back">
          ‹ {t('jobs.project')}
        </Link>
      )}

      <header className="job-head">
        <div className="job-meta">
          <StatusBadge row={config.row('job-statuses', j.statusId)} />
          <span className="muted small">
            {j.plannedDate && `${t('jobs.plannedFor', { date: date(j.plannedDate) })} · `}
            {t('jobs.deadline')} {date(j.deadline)} · {t('jobs.minutes', { n: j.estimatedMinutes })}
          </span>
        </div>
        <h1>{label(config.row('job-types', j.typeId)?.label)}</h1>
        <p className="job-address">{formatAddress(j.address)}</p>
        {j.location && (
          <div className="job-nav">
            <a className="btn btn-secondary big" href={wazeUrl(j.location)} target="_blank" rel="noreferrer">
              {t('job.waze')}
            </a>
            <a className="btn btn-secondary big" href={navigationUrl(j.location)} target="_blank" rel="noreferrer">
              {t('job.maps')}
            </a>
          </div>
        )}
        <CallButtons contacts={j.contacts} />
      </header>

      <div className="job-section">
        <h2>{t('job.sign')}</h2>
        <p>{label(config.row('advertisement-types', j.advertisementTypeId)?.label)}</p>
        {j.description && (
          <p className="job-note prewrap">
            {t('jobs.description')}: “{j.description}”
          </p>
        )}
      </div>

      {j.price && (
        <div className="job-section">
          <h2>{t('price.title')}</h2>
          <PriceBreakdown price={j.price} />
        </div>
      )}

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
        {j.items.length === 0 && <p className="muted">{t('job.toolsOnly')}</p>}
      </div>

      <div className="job-section">
        <h2>{t('jobs.photos')}</h2>
        <div className="job-photos">
          {j.photos.map((p) => (
            <figure key={p.id}>
              <a href={p.url} target="_blank" rel="noreferrer">
                <img src={p.url} alt={t('jobs.photoAlt', { date: date(p.takenAt ?? p.createdAt) })} loading="lazy" />
              </a>
              <figcaption>
                {time(p.takenAt ?? p.createdAt)}
                {canAddPhotos && (isOffice(user.role) || p.uploadedById === user.id) && (
                  <button type="button" className="btn btn-link" onClick={() => removePhoto.mutate(p.url)}>
                    {t('common.remove')}
                  </button>
                )}
              </figcaption>
            </figure>
          ))}
          {canAddPhotos && (
            <button type="button" className="job-add-photo" aria-label={t('jobs.takePhoto')} aria-busy={upload.isPending || undefined} disabled={upload.isPending} onClick={() => fileInput.current?.click()}>
              {upload.isPending ? t('common.loading') : t('job.addPhoto')}
            </button>
          )}
        </div>
        {j.photos.length === 0 && !canAddPhotos && <p className="muted">{t('jobs.noPhotos')}</p>}
        {installer && j.phase === 'PLANNED' && <p className="muted small">{t('job.photosAfterStart')}</p>}
        {canAddPhotos && (
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              if (files.length) upload.mutate(files);
            }}
          />
        )}
        <ErrorMessage error={upload.error ?? removePhoto.error} />
      </div>

      {installer && j.phase === 'WORK_DONE' && <p className="muted small">{t('job.finished')}</p>}

      {(next.data ?? []).length > 0 && (
        <div className="job-actions">
          {next.data!.map((s) => (
            <Button
              key={s.toStatusId}
              variant={variantOf(s)}
              className="big"
              disabled={missingPhoto(s)}
              title={missingPhoto(s) ? t('jobs.photoFirst') : undefined}
              busy={change.isPending && change.variables?.toStatusId === s.toStatusId}
              onClick={() => choose(s)}
            >
              {nameOf(s)}
            </Button>
          ))}
          {next.data!.some(missingPhoto) && <span className="field-hint">{t('jobs.photoFirst')}</span>}
        </div>
      )}
      <ErrorMessage error={change.error} />

      {!installer && j.location && <MapView markers={[{ position: j.location, kind: 'job' }]} />}

      {/* The event log: every step with who did it, the remark and the photos of that step. */}
      <div className="job-section">
        <h2>{t('jobs.history')}</h2>
        <JobEventLog job={j} />
      </div>

      {/* ImmoBoost's internal comments on the job, with its full log; not for the immo company. */}
      {(installer || isOffice(user.role)) && (
        <div className="job-section">
          <CommentsLog target={{ kind: 'job', id: j.id }} />
        </div>
      )}

      <Dialog title={choice ? nameOf(choice) : ''} open={!!choice} onClose={() => setChoice(null)}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (choice) change.mutate({ toStatusId: choice.toStatusId, comment });
          }}
        >
          {choice && kindOf(choice) === 'cannotFinish' ? (
            <Field label={t('job.reason')} hint={t('job.reasonHint')}>
              <textarea rows={4} required value={comment} onChange={(e) => setComment(e.target.value)} />
            </Field>
          ) : (
            <Field label={t('jobs.comment')}>
              <textarea rows={4} required value={comment} onChange={(e) => setComment(e.target.value)} />
            </Field>
          )}
          <ErrorMessage error={change.error} />
          <div className="actions">
            <Button onClick={() => setChoice(null)}>{t('common.cancel')}</Button>
            <Button type="submit" variant="primary" busy={change.isPending}>
              {t('common.confirm')}
            </Button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}

/** Where the phone is now, if it may tell us within a few seconds. */
function currentPosition(): Promise<{ lat: number; lng: number } | null> {
  if (!('geolocation' in navigator)) return Promise.resolve(null);
  return new Promise((resolve) =>
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }),
      () => resolve(null),
      { timeout: 5000, maximumAge: 60_000 },
    ),
  );
}
