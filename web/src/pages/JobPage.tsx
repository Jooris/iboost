import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { JobDetail, NextStatus } from '../api/types';
import { useUser } from '../auth/auth-context';
import { isOffice } from '../auth/roles';
import { navigationUrl } from '../components/map';
import { MapView } from '../components/MapView';
import { Button, Dialog, Empty, ErrorMessage, Field, Loading, StatusBadge } from '../components/ui';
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
  const canAddPhotos = (user.role === 'INSTALLER' && j.phase === 'IN_PROGRESS') || (isOffice(user.role) && j.phase !== 'INVOICED' && j.phase !== 'CANCELLED');
  const missingPhoto = (s: NextStatus) => s.requiresPhoto && j.photos.length === 0;

  const choose = (s: NextStatus) => {
    if (s.requiresComment) setChoice(s);
    else change.mutate({ toStatusId: s.toStatusId });
  };

  return (
    <section>
      <div className="page-header">
        <div>
          {user.role === 'INSTALLER' ? (
            <Link to="/my-day" className="back">
              ← {t('nav.myDay')}
            </Link>
          ) : (
            <Link to={`/projects/${j.projectId}`} className="back">
              ← {t('jobs.project')}
            </Link>
          )}
          <h1>
            {label(config.row('job-types', j.typeId)?.label)} · {label(config.row('advertisement-types', j.advertisementTypeId)?.label)}
          </h1>
          <div className="meta">
            <StatusBadge row={config.row('job-statuses', j.statusId)} />
            <span>{formatAddress(j.address)}</span>
            <span>
              {t('jobs.deadline')}: {date(j.deadline)}
            </span>
            {j.plannedDate && <span>{t('jobs.plannedFor', { date: date(j.plannedDate) })}</span>}
            <span>{t('jobs.minutes', { n: j.estimatedMinutes })}</span>
          </div>
        </div>
        {j.location && (
          <a className="btn btn-secondary" href={navigationUrl(j.location)} target="_blank" rel="noreferrer">
            {t('jobs.navigate')}
          </a>
        )}
      </div>

      {(next.data ?? []).length > 0 && (
        <div className="status-actions">
          {next.data!.map((s) => {
            const to = config.row('job-statuses', s.toStatusId);
            return (
              <Button
                key={s.toStatusId}
                variant={to?.phase === 'CANCELLED' || (to?.phase === 'REQUESTED' && j.phase !== 'PLANNED') ? 'secondary' : 'primary'}
                disabled={missingPhoto(s)}
                title={missingPhoto(s) ? t('jobs.photoFirst') : undefined}
                busy={change.isPending && change.variables?.toStatusId === s.toStatusId}
                onClick={() => choose(s)}
              >
                {t('jobs.moveTo', { status: label(to?.label) })}
              </Button>
            );
          })}
          {next.data!.some(missingPhoto) && <span className="field-hint">{t('jobs.photoFirst')}</span>}
        </div>
      )}
      <ErrorMessage error={change.error} />

      <div className="two-columns">
        <div className="stack">
          {j.description && (
            <>
              <h2>{t('jobs.description')}</h2>
              <p className="prewrap">{j.description}</p>
            </>
          )}
          <h2>{t('jobs.photos')}</h2>
          {j.photos.length === 0 && <Empty>{t('jobs.noPhotos')}</Empty>}
          <div className="photos">
            {j.photos.map((p) => (
              <figure key={p.id}>
                <a href={p.url} target="_blank" rel="noreferrer">
                  <img src={p.url} alt={t('jobs.photoAlt', { date: date(p.takenAt ?? p.createdAt) })} loading="lazy" />
                </a>
                <figcaption>
                  {date(p.takenAt ?? p.createdAt)} {time(p.takenAt ?? p.createdAt)}
                  {canAddPhotos && (isOffice(user.role) || p.uploadedById === user.id) && (
                    <button type="button" className="btn btn-link" onClick={() => removePhoto.mutate(p.url)}>
                      {t('common.remove')}
                    </button>
                  )}
                </figcaption>
              </figure>
            ))}
          </div>
          {canAddPhotos && (
            <>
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
              <Button variant="primary" className="big" busy={upload.isPending} onClick={() => fileInput.current?.click()}>
                {t('jobs.takePhoto')}
              </Button>
            </>
          )}
          <ErrorMessage error={upload.error ?? removePhoto.error} />

          <h2>{t('jobs.materials')}</h2>
          {j.items.length === 0 ? (
            <Empty>{t('jobs.noMaterials')}</Empty>
          ) : (
            <table className="table compact">
              <tbody>
                {j.items.map((i) => (
                  <tr key={`${i.itemId}-${i.direction}`}>
                    <td>{i.direction === 'OUT' ? t('jobs.bring') : t('jobs.bringBack')}</td>
                    <td className="num">{i.quantity}×</td>
                    <td>
                      {i.name} <span className="muted">{i.kind === 'TOOL' ? t('jobs.tool') : ''}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="stack">
          {j.location && <MapView markers={[{ position: j.location, kind: 'job' }]} />}
          <h2>{t('jobs.history')}</h2>
          <ol className="timeline">
            {j.history.map((h) => (
              <li key={h.id}>
                <StatusBadge row={config.row('job-statuses', h.toStatusId)} /> <span className="muted">
                  {date(h.createdAt)} {time(h.createdAt)}
                  {h.automatic ? ` · ${t('jobs.automatic')}` : ''}
                </span>
                {h.comment && <p className="prewrap">{h.comment}</p>}
              </li>
            ))}
          </ol>
        </div>
      </div>

      <Dialog title={choice ? t('jobs.moveTo', { status: label(config.row('job-statuses', choice.toStatusId)?.label) }) : ''} open={!!choice} onClose={() => setChoice(null)}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (choice) change.mutate({ toStatusId: choice.toStatusId, comment });
          }}
        >
          <Field label={t('jobs.comment')}>
            <textarea rows={4} required value={comment} onChange={(e) => setComment(e.target.value)} />
          </Field>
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
