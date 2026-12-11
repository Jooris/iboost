import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { Advertisement, InstallationMethod, Item, JobDetail, NextStatus, ProjectDetail, ProjectJob } from '../api/types';
import { useUser } from '../auth/auth-context';
import { isImmo } from '../auth/roles';
import { PriceTag } from '../components/JobPriceView';
import { MapView } from '../components/MapView';
import { Button, Dialog, Empty, ErrorMessage, Field, Loading, StatusBadge } from '../components/ui';
import { formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';
import { stepsWithPhotos } from './job-steps';

/** Job phases in which a job is still open: asked for, but not yet done and approved. */
const OPEN_PHASES = new Set(['REQUESTED', 'PLANNED', 'IN_PROGRESS', 'WORK_DONE']);
/** Project phases in which work can still be requested (the backend's rule). */
const ACTIVE_PROJECT = new Set(['OPEN', 'SIGNED']);

type DialogState = null | 'add' | 'sign' | 'close' | { request: Advertisement } | { remove: Advertisement };

/**
 * One project, for the customer and the office: its advertising with each open task, the work
 * waiting for approval, the actions on the project and on each advertisement, the location and the history.
 */
export function ProjectDetailPage() {
  const { id = '' } = useParams();
  const { t, label, date } = useI18n();
  const user = useUser();
  const config = useConfig();
  const queryClient = useQueryClient();
  const project = useQuery({ queryKey: ['project', id], queryFn: () => api.get<ProjectDetail>(`/projects/${id}`) });
  const items = useQuery({ queryKey: ['items'], queryFn: () => api.get<Item[]>('/items'), staleTime: 10 * 60_000 });
  const methods = useQuery({ queryKey: ['methods', 'all'], queryFn: () => api.get<InstallationMethod[]>('/installation-methods'), staleTime: 10 * 60_000 });
  const [dialog, setDialog] = useState<DialogState>(null);
  const canRequest = isImmo(user.role) || user.role === 'ADMIN';

  const refresh = () => {
    setDialog(null);
    queryClient.invalidateQueries({ queryKey: ['project', id] });
    queryClient.invalidateQueries({ queryKey: ['projects'] });
  };
  const action = useMutation({ mutationFn: (path: string) => api.post(path), onSuccess: refresh });
  const setLocation = useMutation({
    mutationFn: (location: { lat: number; lng: number }) => api.patch(`/projects/${id}`, { location }),
    onSuccess: refresh,
  });
  const openDialog = (d: DialogState) => {
    action.reset();
    setDialog(d);
  };

  if (project.isPending) return <Loading />;
  if (project.error) return <ErrorMessage error={project.error} />;
  const p = project.data;
  const active = ACTIVE_PROJECT.has(p.phase);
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
  const onSite = p.advertisements.filter((a) => !['CANCELLED', 'REMOVED'].includes(adPhase(a) ?? '')).length;
  const toReview = p.jobs.filter((j) => jobPhase(j) === 'WORK_DONE');
  const forRent = config.row('purposes', p.purposeId)?.code === 'FOR_RENT';
  const mapsUrl = p.location ? `https://www.google.com/maps/search/?api=1&query=${p.location.lat},${p.location.lng}` : null;

  return (
    <section className="project-detail">
      <div className="page-header">
        <div>
          <Link to="/projects" className="back">
            ← {t('projects.title')}
          </Link>
          <h1>{formatAddress(p)}</h1>
          <div className="meta">
            <StatusBadge row={config.row('project-statuses', p.statusId)} />
            {p.reference && <span>{p.reference}</span>}
            <span>{label(config.row('purposes', p.purposeId)?.label)}</span>
            <span>{label(config.row('real-estate-types', p.realEstateTypeId)?.label)}</span>
            <span>
              {t('projects.urgency')}: {label(config.row('urgencies', p.urgencyId)?.label).toLowerCase()}
            </span>
          </div>
        </div>
        {mapsUrl && (
          <a className="btn btn-secondary" href={mapsUrl} target="_blank" rel="noreferrer">
            🗺️ {t('detail.openMaps')}
          </a>
        )}
      </div>

      {p.phase === 'CLOSING' && <p className="alert alert-info">{t('detail.closing')}</p>}

      <div className="detail-columns">
        <div className="stack">
          {toReview.map((j) => (
            <ApprovalCard key={j.id} job={j} adTitle={adTitle(p.advertisements.find((a) => a.id === j.advertisementId))} customer={isImmo(user.role)} projectId={id} />
          ))}

          <section aria-label={t('projects.ads', { n: onSite })}>
            <div className="section-header">
              <h2>{t('projects.ads', { n: onSite })}</h2>
              {canRequest && p.phase === 'OPEN' && (
                <Button variant="primary" onClick={() => openDialog('add')}>
                  ＋ {t('ads.add')}
                </Button>
              )}
            </div>
            {p.advertisements.length === 0 && <Empty>{t('ads.none')}</Empty>}
            <ul className="plain ad-list">
              {p.advertisements.map((ad) => {
                const job = openJob(ad);
                const state = adPhase(ad);
                const method = methods.data?.find((m) => m.id === ad.methodId);
                const facts = [
                  method && label(method.label),
                  label(config.row('ground-types', ad.groundTypeId ?? '')?.label),
                  ad.widthCm && ad.heightCm ? t('detail.size', { w: ad.widthCm, h: ad.heightCm }) : '',
                  ad.hasSignedSticker ? t('detail.stickerDone') : '',
                ].filter(Boolean);
                const removing = beingRemoved(ad);
                const canService = canRequest && active && state === 'ACTIVE' && !removing;
                const canRemove = canRequest && active && (state === 'ACTIVE' || state === 'REQUESTED') && !removing;
                return (
                  <li key={ad.id} className="ad-row" aria-label={adTitle(ad)}>
                    <div className="ad-row-top">
                      <strong>{adTitle(ad)}</strong>
                      <StatusBadge row={config.row('advertisement-states', ad.stateId)} />
                    </div>
                    {facts.length > 0 && <div className="muted small-text">{facts.join(' · ')}</div>}
                    {ad.placementNotes && <div className="quote">“{ad.placementNotes}”</div>}
                    {job ? (
                      <div className="small-text">
                        {t('projects.openJob')}: <Link to={`/jobs/${job.id}`}>{label(config.row('job-types', job.typeId)?.label)}</Link>{' '}
                        <StatusBadge row={config.row('job-statuses', job.statusId)} />{' '}
                        <span className="muted">{jobWhen(job, jobPhase(job), t, date)}</span>
                        {job.price && <> · <PriceTag price={job.price} /></>}
                      </div>
                    ) : (
                      <div className="muted small-text">{t('projects.noOpenJob')}</div>
                    )}
                    {(canService || canRemove) && (
                      <div className="actions">
                        {canService && (
                          <Button className="small" onClick={() => openDialog({ request: ad })}>
                            🔧 {t('ads.request')}
                          </Button>
                        )}
                        {canRemove && (
                          <Button className="small" onClick={() => openDialog({ remove: ad })}>
                            📤 {state === 'ACTIVE' ? t('detail.removeAd') : t('detail.cancelAd')}
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {canRequest && active && (
            <div className="actions project-actions">
              {p.phase === 'OPEN' && <Button onClick={() => openDialog('sign')}>🏷️ {forRent ? t('detail.rented') : t('detail.sold')}</Button>}
              <Button variant="danger" onClick={() => openDialog('close')}>
                {t('projects.close')}
              </Button>
            </div>
          )}

          <History project={p} adTitle={(adId) => adTitle(p.advertisements.find((a) => a.id === adId))} />
        </div>

        <div className="stack">
          <h2>{t('projects.location')}</h2>
          {!p.location && <p className="alert alert-warning">{t('projects.noLocation')}</p>}
          <MapView
            markers={p.location ? [{ position: p.location, kind: 'pin' }] : []}
            onPick={canRequest && p.phase !== 'CLOSED' ? (loc) => setLocation.mutate(loc) : undefined}
            className="map-tall"
          />
          {canRequest && p.phase !== 'CLOSED' && <p className="field-hint">{t('projects.moveHint')}</p>}
          <ErrorMessage error={setLocation.error} />
          {p.accessNotes && (
            <dl className="stop-facts">
              <dt>{t('projects.accessNotes')}</dt>
              <dd className="prewrap">{p.accessNotes}</dd>
            </dl>
          )}
        </div>
      </div>

      <Dialog title={forRent ? t('detail.rented') : t('detail.sold')} open={dialog === 'sign'} onClose={() => setDialog(null)}>
        <p>{t('projects.signConfirm')}</p>
        <ErrorMessage error={action.error} />
        <div className="actions">
          <Button onClick={() => setDialog(null)}>{t('common.cancel')}</Button>
          <Button variant="primary" busy={action.isPending} onClick={() => action.mutate(`/projects/${id}/sign`)}>
            {t('common.confirm')}
          </Button>
        </div>
      </Dialog>
      <Dialog title={t('projects.close')} open={dialog === 'close'} onClose={() => setDialog(null)}>
        <p>{t('projects.closeConfirm')}</p>
        <ErrorMessage error={action.error} />
        <div className="actions">
          <Button onClick={() => setDialog(null)}>{t('common.cancel')}</Button>
          <Button variant="danger" busy={action.isPending} onClick={() => action.mutate(`/projects/${id}/close`)}>
            {t('projects.close')}
          </Button>
        </div>
      </Dialog>
      {dialog && typeof dialog === 'object' && 'remove' in dialog && (
        <Dialog title={adPhase(dialog.remove) === 'ACTIVE' ? t('detail.removeAd') : t('detail.cancelAd')} open onClose={() => setDialog(null)}>
          <p>{adPhase(dialog.remove) === 'ACTIVE' ? t('ads.removeConfirm') : t('detail.cancelAdConfirm')}</p>
          <ErrorMessage error={action.error} />
          <div className="actions">
            <Button onClick={() => setDialog(null)}>{t('common.cancel')}</Button>
            <Button variant="danger" busy={action.isPending} onClick={() => action.mutate(`/advertisements/${dialog.remove.id}/removal`)}>
              {t('common.confirm')}
            </Button>
          </div>
        </Dialog>
      )}
      {dialog && typeof dialog === 'object' && 'request' in dialog && <RequestDialog ad={dialog.request} title={adTitle(dialog.request)} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === 'add' && <AddAdvertisementDialog project={p} items={items.data ?? []} onClose={() => setDialog(null)} onDone={refresh} />}
    </section>
  );
}

/** When a job happens: the planned day once it is planned, otherwise its deadline. */
function jobWhen(job: ProjectJob, phase: string, t: ReturnType<typeof useI18n>['t'], date: ReturnType<typeof useI18n>['date']) {
  if (job.plannedDate && phase !== 'REQUESTED') return t('jobs.plannedFor', { date: date(job.plannedDate) });
  return `${t('jobs.deadline')} ${date(job.deadline)}`;
}

/**
 * Finished work on this project with the statuses this user may move it to: the customer approves or
 * rejects validated work, the office validates or rejects finished work. Hidden when there is nothing to decide.
 */
function ApprovalCard({ job, adTitle, customer, projectId }: { job: ProjectJob; adTitle: string; customer: boolean; projectId: string }) {
  const { t, label, date, time } = useI18n();
  const config = useConfig();
  const queryClient = useQueryClient();
  const next = useQuery({ queryKey: ['job', job.id, 'next'], queryFn: () => api.get<NextStatus[]>(`/jobs/${job.id}/next-statuses`) });
  const detail = useQuery({ queryKey: ['job', job.id], queryFn: () => api.get<JobDetail>(`/jobs/${job.id}`), enabled: !!next.data?.length });
  const [choice, setChoice] = useState<NextStatus | null>(null);
  const [comment, setComment] = useState('');

  const change = useMutation({
    mutationFn: (s: { toStatusId: string; comment?: string }) => api.post(`/jobs/${job.id}/status`, { ...s, expectedFromStatusId: job.statusId }),
    onSuccess: () => {
      setChoice(null);
      setComment('');
      queryClient.invalidateQueries({ queryKey: ['project', projectId] });
      queryClient.invalidateQueries({ queryKey: ['job', job.id] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
  });

  if (!next.data?.length) return next.error ? <ErrorMessage error={next.error} /> : null;
  const buttonLabel = (s: NextStatus) => {
    const to = config.row('job-statuses', s.toStatusId);
    if (to?.phase === 'ACCEPTED') return t('detail.approve');
    if (s.requiresComment) return t('detail.reject');
    return label(to?.label);
  };
  const photos = detail.data?.photos ?? [];

  return (
    <section className="approval" aria-label={customer ? t('detail.waitingForYou') : t('detail.toCheck')}>
      <strong>✅ {customer ? t('detail.waitingForYou') : t('detail.toCheck')}</strong>
      <div className="small-text">
        {label(config.row('job-types', job.typeId)?.label)} · {adTitle} · {t('review.doneOn', { date: date(job.statusChangedAt) })}
        {job.price && <> · <PriceTag price={job.price} /></>}
      </div>
      {job.description && <div className="quote">“{job.description}”</div>}
      {detail.isPending ? (
        <Loading />
      ) : photos.length === 0 ? (
        <p className="muted small-text">{t('jobs.noPhotos')}</p>
      ) : (
        <div className="photos">
          {photos.map((ph) => (
            <figure key={ph.id}>
              <a href={ph.url} target="_blank" rel="noreferrer">
                <img src={ph.url} alt={t('jobs.photoAlt', { date: date(ph.takenAt ?? ph.createdAt) })} loading="lazy" />
              </a>
              <figcaption>
                {date(ph.takenAt ?? ph.createdAt)} {time(ph.takenAt ?? ph.createdAt)}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      <ErrorMessage error={change.error ?? detail.error} />
      <div className="actions">
        {next.data.map((s) => (
          <Button
            key={s.toStatusId}
            variant={s.requiresComment ? 'danger' : 'primary'}
            busy={change.isPending && change.variables?.toStatusId === s.toStatusId}
            onClick={() => (s.requiresComment ? setChoice(s) : change.mutate({ toStatusId: s.toStatusId }))}
          >
            {buttonLabel(s)}
          </Button>
        ))}
      </div>

      <Dialog title={choice ? buttonLabel(choice) : ''} open={!!choice} onClose={() => setChoice(null)}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (choice) change.mutate({ toStatusId: choice.toStatusId, comment });
          }}
        >
          <Field label={t('review.reason')} hint={t('detail.rejectHint')}>
            <textarea rows={4} required value={comment} onChange={(e) => setComment(e.target.value)} />
          </Field>
          <ErrorMessage error={change.error} />
          <div className="actions">
            <Button onClick={() => setChoice(null)}>{t('common.cancel')}</Button>
            <Button type="submit" variant="danger" busy={change.isPending}>
              {buttonLabel(choice ?? { toStatusId: '', requiresComment: true, requiresPhoto: false })}
            </Button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}

/** Every job of the project, newest change first, as a timeline; each one opens on its steps and photos. */
function History({ project, adTitle }: { project: ProjectDetail; adTitle: (adId: string) => string }) {
  const { t, label, date } = useI18n();
  const config = useConfig();
  const jobs = [...project.jobs].sort((a, b) => b.statusChangedAt.localeCompare(a.statusChangedAt));
  return (
    <section aria-label={t('detail.history')}>
      <h2>{t('detail.history')}</h2>
      {jobs.length === 0 ? (
        <Empty>{t('detail.historyNone')}</Empty>
      ) : (
        <ol className="plain timeline">
          {jobs.map((j) => {
            const status = config.row('job-statuses', j.statusId);
            return (
              <li key={j.id} className="timeline-item">
                <i className="timeline-dot" style={status?.color ? { background: status.color } : undefined} aria-hidden="true" />
                <div className="timeline-head">
                  <Link to={`/jobs/${j.id}`}>
                    <strong>{label(config.row('job-types', j.typeId)?.label)}</strong>
                  </Link>
                  <StatusBadge row={status} />
                  <PriceTag price={j.price} />
                </div>
                <div className="muted small-text">
                  {[adTitle(j.advertisementId), date(j.statusChangedAt), `${t('projects.urgency').toLowerCase()} ${label(config.row('urgencies', j.urgencyId)?.label).toLowerCase()}`]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
                {j.description && <div className="quote">“{j.description}”</div>}
                <JobSteps jobId={j.id} />
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/** A job's status changes with their comments, and its photos; loaded only when opened. */
function JobSteps({ jobId }: { jobId: string }) {
  const { t, label, date, time } = useI18n();
  const config = useConfig();
  const [open, setOpen] = useState(false);
  const detail = useQuery({ queryKey: ['job', jobId], queryFn: () => api.get<JobDetail>(`/jobs/${jobId}`), enabled: open });
  const grouped = detail.data && stepsWithPhotos(detail.data.history, detail.data.photos);
  const photoList = (photos: JobDetail['photos']) =>
    photos.length > 0 && (
      <div className="photos">
        {photos.map((ph) => (
          <a key={ph.id} href={ph.url} target="_blank" rel="noreferrer">
            <img src={ph.url} alt={t('jobs.photoAlt', { date: date(ph.takenAt ?? ph.createdAt) })} loading="lazy" />
          </a>
        ))}
      </div>
    );
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{t('detail.steps')}</summary>
      <ErrorMessage error={detail.error} />
      {open && detail.isPending && <Loading />}
      {detail.data && grouped && (
        <>
          <ul className="plain small-text steps">
            {grouped.steps.map((h) => (
              <li key={h.id}>
                <StatusBadge row={config.row('job-statuses', h.toStatusId)} />{' '}
                <span className="muted">
                  {date(h.createdAt)} {time(h.createdAt)}
                  {h.automatic ? ` · ${t('jobs.automatic')}` : ''}
                </span>
                {h.comment && <div className="quote">“{h.comment}”</div>}
                {photoList(h.photos)}
              </li>
            ))}
          </ul>
          {photoList(grouped.earlier)}
          {detail.data.history.length === 0 && detail.data.photos.length === 0 && <p className="muted small-text">{label(config.row('job-statuses', detail.data.statusId)?.label)}</p>}
        </>
      )}
    </details>
  );
}

function RequestDialog({ ad, title, onClose, onDone }: { ad: Advertisement; title: string; onClose: () => void; onDone: () => void }) {
  const { t, label } = useI18n();
  const config = useConfig();
  const types = config.list('job-types').filter((r) => r.customerRequestable);
  const [pickedType, setJobTypeId] = useState('');
  // Until one is picked, the first type: the one the select shows.
  const jobTypeId = types.some((r) => r.id === pickedType) ? pickedType : (types[0]?.id ?? '');
  const [description, setDescription] = useState('');
  const [urgencyId, setUrgencyId] = useState('');
  const send = useMutation({
    mutationFn: () => api.post(`/advertisements/${ad.id}/requests`, { jobTypeId, description, ...(urgencyId && { urgencyId }) }),
    onSuccess: onDone,
  });
  return (
    <Dialog title={t('ads.request')} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          send.mutate();
        }}
      >
        <p className="muted">{title}</p>
        <Field label={t('ads.requestType')}>
          <select value={jobTypeId} onChange={(e) => setJobTypeId(e.target.value)} required>
            {types.map((r) => (
              <option key={r.id} value={r.id}>
                {label(r.label)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('ads.describe')}>
          <textarea rows={4} required value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label={t('projects.urgency')}>
          <select value={urgencyId} onChange={(e) => setUrgencyId(e.target.value)}>
            <option value="">{t('ads.sameUrgency')}</option>
            {config.list('urgencies').map((r) => (
              <option key={r.id} value={r.id}>
                {label(r.label)}
              </option>
            ))}
          </select>
        </Field>
        <ErrorMessage error={send.error} />
        <div className="actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={send.isPending}>
            {t('ads.send')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * A new advertisement, which requests its installation. The installation method is suggested from the
 * type, ground, size and type of property; the first match is picked until the customer chooses.
 */
function AddAdvertisementDialog({ project, items, onClose, onDone }: { project: ProjectDetail; items: Item[]; onClose: () => void; onDone: () => void }) {
  const { t, label } = useI18n();
  const config = useConfig();
  const adTypes = config.list('advertisement-types');
  const [pickedType, setTypeId] = useState('');
  // Until one is picked, the first type: the one the select shows.
  const typeId = adTypes.some((r) => r.id === pickedType) ? pickedType : (adTypes[0]?.id ?? '');
  const [groundTypeId, setGroundTypeId] = useState('');
  const [widthCm, setWidth] = useState('');
  const [heightCm, setHeight] = useState('');
  const [productItemId, setProduct] = useState('');
  /** null: not chosen yet, so the suggestion applies; '' lets ImmoBoost decide. */
  const [chosenMethod, setMethod] = useState<string | null>(null);
  const [urgencyId, setUrgencyId] = useState('');
  const [placementNotes, setNotes] = useState('');

  const products = items.filter((i) => i.advertisementTypeId === typeId && (!i.purposeId || i.purposeId === project.purposeId));
  const methods = useQuery({
    queryKey: ['methods', typeId, groundTypeId, project.realEstateTypeId, widthCm, heightCm],
    queryFn: () =>
      api.get<InstallationMethod[]>('/installation-methods/suggest', {
        advertisementTypeId: typeId,
        groundTypeId,
        realEstateTypeId: project.realEstateTypeId,
        widthCm,
        heightCm,
      }),
    enabled: !!typeId,
  });
  const suggested = methods.data?.[0];
  const methodId = chosenMethod ?? suggested?.id ?? '';

  const add = useMutation({
    mutationFn: () =>
      api.post(`/projects/${project.id}/advertisements`, {
        typeId,
        groundTypeId: groundTypeId || null,
        widthCm: widthCm ? Number(widthCm) : null,
        heightCm: heightCm ? Number(heightCm) : null,
        productItemId: productItemId || null,
        methodId: methodId || null,
        placementNotes: placementNotes || null,
        ...(urgencyId && { urgencyId }),
      }),
    onSuccess: onDone,
  });

  const methodHint = methods.data?.length === 0 ? t('ads.noMethod') : suggested && methodId === suggested.id ? t('detail.methodSuggested') : undefined;

  return (
    <Dialog title={t('ads.add')} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate();
        }}
      >
        <Field label={t('ads.type')}>
          <select value={typeId} onChange={(e) => (setTypeId(e.target.value), setProduct(''), setMethod(null))} required>
            {adTypes.map((r) => (
              <option key={r.id} value={r.id}>
                {label(r.label)}
              </option>
            ))}
          </select>
        </Field>
        <div className="row">
          <Field label={t('ads.ground')}>
            <select value={groundTypeId} onChange={(e) => (setGroundTypeId(e.target.value), setMethod(null))}>
              <option value="">—</option>
              {config.list('ground-types').map((r) => (
                <option key={r.id} value={r.id}>
                  {label(r.label)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('ads.width')}>
            <input type="number" min={1} inputMode="numeric" value={widthCm} onChange={(e) => (setWidth(e.target.value), setMethod(null))} className="narrow" />
          </Field>
          <Field label={t('ads.height')}>
            <input type="number" min={1} inputMode="numeric" value={heightCm} onChange={(e) => (setHeight(e.target.value), setMethod(null))} className="narrow" />
          </Field>
        </div>
        <Field label={t('ads.product')}>
          <select value={productItemId} onChange={(e) => setProduct(e.target.value)}>
            <option value="">{t('ads.productNone')}</option>
            {products.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('ads.method')} hint={methodHint}>
          <select value={methodId} onChange={(e) => setMethod(e.target.value)}>
            <option value="">{t('ads.methodLater')}</option>
            {(methods.data ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.id === suggested?.id ? t('detail.suggested', { method: label(m.label) }) : label(m.label)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('projects.urgency')}>
          <select value={urgencyId} onChange={(e) => setUrgencyId(e.target.value)}>
            <option value="">{t('ads.sameUrgency')}</option>
            {config.list('urgencies').map((r) => (
              <option key={r.id} value={r.id}>
                {label(r.label)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('ads.placement')} hint={t('ads.placementHint')}>
          <textarea rows={3} value={placementNotes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <ErrorMessage error={add.error} />
        <div className="actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={add.isPending}>
            {t('ads.addAndRequest')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
