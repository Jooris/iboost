import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { Advertisement, Billboard, InstallationMethod, JobDetail, NextStatus, ProjectDetail, ProjectJob } from '../api/types';
import { useUser } from '../auth/auth-context';
import { isImmo, isOffice } from '../auth/roles';
import { BillboardPicture } from '../components/Billboard';
import { sizeText } from '../components/billboard-size';
import { CommentsLog } from '../components/CommentsLog';
import { CallButtons } from '../components/Contacts';
import { PriceTag } from '../components/JobPriceView';
import { MapView } from '../components/MapView';
import { ProjectRestriction } from '../components/PlanningRestriction';
import { useProjectView } from '../components/project-view';
import { AdList, ProjectHistory, ProjectMeta } from '../components/ProjectSummary';
import { Button, Dialog, ErrorMessage, Field, Loading } from '../components/ui';
import { formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';

/** Project phases in which work can still be requested (the backend's rule). */
const ACTIVE_PROJECT = new Set(['OPEN', 'SIGNED']);

type DialogState = null | 'add' | 'sign' | 'close' | { request: Advertisement } | { remove: Advertisement };

/**
 * One project, for the customer and the office: its advertising with each open task, the work
 * waiting for approval, the actions on the project and on each advertisement, the location and the history.
 */
export function ProjectDetailPage() {
  const { id = '' } = useParams();
  const { t, label } = useI18n();
  const user = useUser();
  const config = useConfig();
  const queryClient = useQueryClient();
  const project = useQuery({ queryKey: ['project', id], queryFn: () => api.get<ProjectDetail>(`/projects/${id}`) });
  const view = useProjectView(project.data);
  const { jobPhase, beingRemoved, adPhase, adTitle, adTitleOf, onSite } = view;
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
  const toReview = p.jobs.filter((j) => jobPhase(j) === 'WORK_DONE');
  const forRent = config.row('purposes', p.purposeId)?.code === 'FOR_RENT';
  const mapsUrl = p.location ? `https://www.google.com/maps/search/?api=1&query=${p.location.lat},${p.location.lng}` : null;

  return (
    <section className="project-detail readable">
      <div className="page-header">
        <div>
          <Link to="/projects" className="back">
            ← {t('projects.title')}
          </Link>
          <h1>{formatAddress(p)}</h1>
          <ProjectMeta project={p} />
        </div>
        {mapsUrl && (
          <a className="btn btn-secondary" href={mapsUrl} target="_blank" rel="noreferrer">
            🗺️ {t('detail.openMaps')}
          </a>
        )}
      </div>

      <CallButtons contacts={p.contacts} />
      {p.phase === 'CLOSING' && <p className="alert alert-info">{t('detail.closing')}</p>}

      <div className="detail-columns">
        <div className="stack">
          {toReview.map((j) => (
            <ApprovalCard key={j.id} job={j} adTitle={adTitleOf(j.advertisementId)} customer={isImmo(user.role)} projectId={id} />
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
            <AdList
              project={p}
              view={view}
              actions={(ad) => {
                const state = adPhase(ad);
                const removing = beingRemoved(ad);
                const canService = canRequest && active && state === 'ACTIVE' && !removing;
                const canRemove = canRequest && active && (state === 'ACTIVE' || state === 'REQUESTED') && !removing;
                return (
                  (canService || canRemove) && (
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
                  )
                );
              }}
            />
          </section>

          {canRequest && active && (
            <div className="actions project-actions">
              {p.phase === 'OPEN' && <Button onClick={() => openDialog('sign')}>🏷️ {forRent ? t('detail.rented') : t('detail.sold')}</Button>}
              <Button variant="danger" onClick={() => openDialog('close')}>
                {t('projects.close')}
              </Button>
            </div>
          )}

          <ProjectHistory project={p} adTitle={adTitleOf} />

          {/* ImmoBoost's own conversation about the project and its jobs; the immo company never sees it. */}
          {isOffice(user.role) && (
            <CommentsLog
              target={{ kind: 'project', id: p.id }}
              jobs={p.jobs.map((j) => ({ id: j.id, name: `${label(config.row('job-types', j.typeId)?.label)} · ${adTitleOf(j.advertisementId)}` }))}
            />
          )}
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
          <ProjectRestriction projectId={p.id} rules={p.planningRestriction} canEdit={(canRequest || user.role === 'PLANNER') && p.phase !== 'CLOSED'} />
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
      {dialog === 'add' && <AddAdvertisementDialog project={p} onClose={() => setDialog(null)} onDone={refresh} />}
    </section>
  );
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
function AddAdvertisementDialog({ project, onClose, onDone }: { project: ProjectDetail; onClose: () => void; onDone: () => void }) {
  const { t, label } = useI18n();
  const config = useConfig();
  const adTypes = config.list('advertisement-types');
  const [pickedType, setTypeId] = useState('');
  // Until one is picked, the first type: the one the select shows.
  const typeId = adTypes.some((r) => r.id === pickedType) ? pickedType : (adTypes[0]?.id ?? '');
  const [groundTypeId, setGroundTypeId] = useState('');
  const [widthCm, setWidth] = useState('');
  const [heightCm, setHeight] = useState('');
  const [pickedBillboard, setBillboard] = useState('');
  /** null: not chosen yet, so the suggestion applies; '' lets ImmoBoost decide. */
  const [chosenMethod, setMethod] = useState<string | null>(null);
  const [urgencyId, setUrgencyId] = useState('');
  const [placementNotes, setNotes] = useState('');

  // The customer's billboards that suit the type, the purpose and the type of property; the only one is picked by itself.
  const billboards = useQuery({
    queryKey: ['billboards', 'matching', project.id, typeId],
    queryFn: () => api.get<Billboard[]>('/billboards/matching', { projectId: project.id, advertisementTypeId: typeId }),
    enabled: !!typeId,
  });
  const fitting = billboards.data ?? [];
  const billboard = fitting.find((b) => b.id === pickedBillboard) ?? (fitting.length === 1 ? fitting[0] : undefined);
  const noBillboard = billboards.isSuccess && fitting.length === 0;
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
        billboardId: billboard?.id,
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
          <select value={typeId} onChange={(e) => (setTypeId(e.target.value), setBillboard(''), setMethod(null))} required>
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
        {noBillboard ? (
          <p className="alert alert-warning" role="alert">
            ⚠ {t('ads.noBillboard')}
          </p>
        ) : (
          <Field label={t('ads.billboard')}>
            <select value={billboard?.id ?? ''} onChange={(e) => setBillboard(e.target.value)} required disabled={billboards.isPending}>
              {fitting.length !== 1 && <option value="">{t('ads.billboardPick')}</option>}
              {fitting.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {sizeText(b) && ` · ${sizeText(b)}`}
                </option>
              ))}
            </select>
          </Field>
        )}
        <ErrorMessage error={billboards.error} />
        {billboard && <BillboardPicture billboard={billboard} size="large" />}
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
          <Button type="submit" variant="primary" busy={add.isPending} disabled={!billboard}>
            {t('ads.addAndRequest')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
