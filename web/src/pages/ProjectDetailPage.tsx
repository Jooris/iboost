import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { Advertisement, InstallationMethod, Item, ProjectDetail, ProjectJob } from '../api/types';
import { useUser } from '../auth/auth-context';
import { isImmo } from '../auth/roles';
import { MapView } from '../components/MapView';
import { Button, Dialog, Empty, ErrorMessage, Field, Loading, StatusBadge } from '../components/ui';
import { formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';

const OPEN_PHASES = new Set(['REQUESTED', 'PLANNED', 'IN_PROGRESS', 'WORK_DONE']);

export function ProjectDetailPage() {
  const { id = '' } = useParams();
  const { t, label, date } = useI18n();
  const user = useUser();
  const config = useConfig();
  const queryClient = useQueryClient();
  const project = useQuery({ queryKey: ['project', id], queryFn: () => api.get<ProjectDetail>(`/projects/${id}`) });
  const [dialog, setDialog] = useState<null | 'add' | 'sign' | 'close' | { request: Advertisement } | { remove: Advertisement }>(null);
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

  if (project.isPending) return <Loading />;
  if (project.error) return <ErrorMessage error={project.error} />;
  const p = project.data;
  const phase = p.phase;
  const jobPhase = (job: ProjectJob) => config.row('job-statuses', job.statusId)?.phase ?? '';
  const openJob = (ad: Advertisement) => p.jobs.filter((j) => j.advertisementId === ad.id && OPEN_PHASES.has(jobPhase(j))).at(-1);
  const adPhase = (ad: Advertisement) => config.row('advertisement-states', ad.stateId)?.phase;

  return (
    <section>
      <div className="page-header">
        <div>
          <Link to="/projects" className="back">
            ← {t('projects.title')}
          </Link>
          <h1>{formatAddress(p)}</h1>
          <div className="meta">
            <StatusBadge row={config.row('project-statuses', p.statusId)} />
            <span>{label(config.row('purposes', p.purposeId)?.label)}</span>
            <span>{label(config.row('real-estate-types', p.realEstateTypeId)?.label)}</span>
            <span>
              {t('projects.urgency')}: {label(config.row('urgencies', p.urgencyId)?.label)}
            </span>
            {p.reference && <span>#{p.reference}</span>}
          </div>
        </div>
        {canRequest && phase !== 'CLOSED' && phase !== 'CLOSING' && (
          <div className="actions">
            {phase === 'OPEN' && <Button onClick={() => setDialog('sign')}>{t('projects.sign')}</Button>}
            <Button variant="danger" onClick={() => setDialog('close')}>
              {t('projects.close')}
            </Button>
          </div>
        )}
      </div>

      <div className="two-columns">
        <div className="stack">
          <div className="section-header">
            <h2>{t('ads.title')}</h2>
            {canRequest && phase === 'OPEN' && (
              <Button variant="primary" onClick={() => setDialog('add')}>
                {t('ads.add')}
              </Button>
            )}
          </div>
          {p.advertisements.length === 0 && <Empty>{t('ads.none')}</Empty>}
          {p.advertisements.map((ad) => {
            const job = openJob(ad);
            const state = adPhase(ad);
            return (
              <article key={ad.id} className="card">
                <div className="card-header">
                  <strong>{label(config.row('advertisement-types', ad.typeId)?.label)}</strong>
                  <StatusBadge row={config.row('advertisement-states', ad.stateId)} />
                  {ad.hasSignedSticker && <span className="badge">{t('ads.sticker')}</span>}
                </div>
                {job && (
                  <p>
                    <Link to={`/jobs/${job.id}`}>
                      {label(config.row('job-types', job.typeId)?.label)} – {label(config.row('job-statuses', job.statusId)?.label)}
                    </Link>
                    {job.plannedDate ? ` · ${t('jobs.plannedFor', { date: date(job.plannedDate) })}` : ` · ${t('jobs.deadline')}: ${date(job.deadline)}`}
                  </p>
                )}
                {ad.placementNotes && <p className="muted">{ad.placementNotes}</p>}
                {canRequest && (state === 'ACTIVE' || state === 'REQUESTED') && (
                  <div className="actions">
                    {state === 'ACTIVE' && <Button onClick={() => setDialog({ request: ad })}>{t('ads.request')}</Button>}
                    <Button variant="link" onClick={() => setDialog({ remove: ad })}>
                      {t('ads.remove')}
                    </Button>
                  </div>
                )}
                <details>
                  <summary>{t('ads.history')}</summary>
                  <ul className="plain">
                    {p.jobs
                      .filter((j) => j.advertisementId === ad.id)
                      .map((j) => (
                        <li key={j.id}>
                          <Link to={`/jobs/${j.id}`}>{label(config.row('job-types', j.typeId)?.label)}</Link> <StatusBadge row={config.row('job-statuses', j.statusId)} />{' '}
                          <span className="muted">{date(j.statusChangedAt)}</span>
                        </li>
                      ))}
                  </ul>
                </details>
              </article>
            );
          })}
        </div>
        <div className="stack">
          <h2>{t('projects.location')}</h2>
          {!p.location && <p className="alert alert-warning">{t('projects.noLocation')}</p>}
          <MapView
            markers={p.location ? [{ position: p.location, kind: 'pin' }] : []}
            onPick={canRequest && phase !== 'CLOSED' ? (loc) => setLocation.mutate(loc) : undefined}
            className="map-tall"
          />
          {canRequest && <p className="field-hint">{t('projects.moveHint')}</p>}
          <ErrorMessage error={setLocation.error} />
          {p.accessNotes && (
            <>
              <h3>{t('projects.accessNotes')}</h3>
              <p>{p.accessNotes}</p>
            </>
          )}
        </div>
      </div>

      <Dialog title={t('projects.sign')} open={dialog === 'sign'} onClose={() => setDialog(null)}>
        <p>{t('projects.signConfirm')}</p>
        <ErrorMessage error={action.error} />
        <div className="actions">
          <Button onClick={() => setDialog(null)}>{t('common.cancel')}</Button>
          <Button variant="primary" busy={action.isPending} onClick={() => action.mutate(`/projects/${id}/sign`)}>
            {t('projects.sign')}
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
      {typeof dialog === 'object' && dialog && 'remove' in dialog && (
        <Dialog title={t('ads.remove')} open onClose={() => setDialog(null)}>
          <p>{t('ads.removeConfirm')}</p>
          <ErrorMessage error={action.error} />
          <div className="actions">
            <Button onClick={() => setDialog(null)}>{t('common.cancel')}</Button>
            <Button variant="danger" busy={action.isPending} onClick={() => action.mutate(`/advertisements/${dialog.remove.id}/removal`)}>
              {t('ads.remove')}
            </Button>
          </div>
        </Dialog>
      )}
      {typeof dialog === 'object' && dialog && 'request' in dialog && <RequestDialog ad={dialog.request} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === 'add' && <AddAdvertisementDialog project={p} onClose={() => setDialog(null)} onDone={refresh} />}
    </section>
  );
}

function RequestDialog({ ad, onClose, onDone }: { ad: Advertisement; onClose: () => void; onDone: () => void }) {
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
  const [productItemId, setProduct] = useState('');
  const [methodId, setMethod] = useState('');
  const [urgencyId, setUrgencyId] = useState('');
  const [placementNotes, setNotes] = useState('');

  const items = useQuery({ queryKey: ['items'], queryFn: () => api.get<Item[]>('/items') });
  const products = (items.data ?? []).filter((i) => i.advertisementTypeId === typeId && (!i.purposeId || i.purposeId === project.purposeId));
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
          <select value={typeId} onChange={(e) => (setTypeId(e.target.value), setProduct(''), setMethod(''))} required>
            {adTypes.map((r) => (
              <option key={r.id} value={r.id}>
                {label(r.label)}
              </option>
            ))}
          </select>
        </Field>
        <div className="row">
          <Field label={t('ads.ground')}>
            <select value={groundTypeId} onChange={(e) => (setGroundTypeId(e.target.value), setMethod(''))}>
              <option value="">—</option>
              {config.list('ground-types').map((r) => (
                <option key={r.id} value={r.id}>
                  {label(r.label)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('ads.width')}>
            <input type="number" min={1} inputMode="numeric" value={widthCm} onChange={(e) => setWidth(e.target.value)} className="narrow" />
          </Field>
          <Field label={t('ads.height')}>
            <input type="number" min={1} inputMode="numeric" value={heightCm} onChange={(e) => setHeight(e.target.value)} className="narrow" />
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
        <Field label={t('ads.method')} hint={methods.data?.length === 0 ? t('ads.noMethod') : undefined}>
          <select value={methodId} onChange={(e) => setMethod(e.target.value)}>
            <option value="">{t('ads.methodLater')}</option>
            {(methods.data ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {label(m.label)}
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
