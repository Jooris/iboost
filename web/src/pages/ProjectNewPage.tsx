import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { Address, LatLng, ListName, PlanningRestrictionRule, Project } from '../api/types';
import { emptyAddress } from '../components/address';
import { AddressFields } from '../components/AddressFields';
import { MapView } from '../components/MapView';
import { restrictionValid, useDescribeRestriction } from '../components/planning-restriction';
import { RestrictionEditor } from '../components/PlanningRestriction';
import { Button, Card, ErrorMessage, Field } from '../components/ui';
import { formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';
import type { MessageKey } from '../i18n/messages';

const STEPS: MessageKey[] = ['projects.step.address', 'projects.step.details', 'projects.step.summary'];

type Form = { reference: string; purposeId: string; realEstateTypeId: string; urgencyId: string; accessNotes: string };

/**
 * A new project in three steps: the address with its pin, what the project is, and an overview.
 * The steps only split the form; it is still one POST /projects at the end.
 */
export function ProjectNewPage() {
  const { t, label } = useI18n();
  const config = useConfig();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [address, setAddress] = useState<Address>(emptyAddress);
  const [form, setForm] = useState<Form>({ reference: '', purposeId: '', realEstateTypeId: '', urgencyId: '', accessNotes: '' });
  const [location, setLocation] = useState<LatLng | null>(null);
  const [restriction, setRestriction] = useState<PlanningRestrictionRule[]>([]);
  const describe = useDescribeRestriction();
  const set = (key: keyof Form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const create = useMutation({
    mutationFn: () =>
      api.post<{ id: string } & Project>('/projects', {
        ...address,
        reference: form.reference || null,
        purposeId: form.purposeId,
        realEstateTypeId: form.realEstateTypeId,
        ...(form.urgencyId && { urgencyId: form.urgencyId }),
        accessNotes: form.accessNotes || null,
        location,
        planningRestriction: restriction.length ? restriction : null,
      }),
    onSuccess: (project) => {
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      navigate(`/projects/${project.id}`);
    },
  });

  const last = step === STEPS.length - 1;
  // Each step is its own form, so the browser checks the required fields of that step before moving on.
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!e.currentTarget.reportValidity() || !restrictionValid(restriction)) return;
    if (last) create.mutate();
    else setStep(step + 1);
  };

  const options = (list: ListName) =>
    config.list(list).map((r) => (
      <option key={r.id} value={r.id}>
        {label(r.label)}
      </option>
    ));
  const nameOf = (list: ListName, id: string) => {
    const row = id ? config.row(list, id) : config.defaultOf(list);
    return row ? label(row.label) : '—';
  };
  const pin = location ? [{ position: location, kind: 'pin' as const }] : [];

  return (
    <section className="project-new readable">
      <div className="page-header">
        <div>
          <Link to="/projects" className="back">
            ← {t('projects.title')}
          </Link>
          <h1>{t('projects.new')}</h1>
          <p className="muted">{t('projects.newIntro')}</p>
        </div>
      </div>

      <ol className="stepper" aria-label={t('projects.steps')}>
        {STEPS.map((key, i) => {
          const state = i < step ? 'done' : i === step ? 'current' : 'todo';
          return (
            <li key={key} className={`stepper-step ${state}`} aria-current={i === step ? 'step' : undefined}>
              <button type="button" disabled={i >= step} onClick={() => setStep(i)}>
                <span className="stepper-circle" aria-hidden="true">
                  {i < step ? '✓' : i + 1}
                </span>
                <span className="stepper-label">{t(key)}</span>
              </button>
            </li>
          );
        })}
      </ol>

      <form onSubmit={submit} className="stack">
        {step === 0 && (
          <Card title={t('projects.step.address')} subtitle={t('projects.addressIntro')}>
            <div className="two-columns">
              <div className="stack">
                <AddressFields value={address} onChange={setAddress} onLocation={setLocation} near={location} />
              </div>
              {/* Not a Field: a map is no form control, and inside a <label> its buttons would take the label's name. */}
              <div className="field">
                <span className="field-label">{t('projects.location')}</span>
                <MapView onPick={setLocation} markers={pin} className="map-tall" />
                <span className="field-hint">{location ? t('projects.moveHint') : t('projects.locationHint')}</span>
              </div>
            </div>
          </Card>
        )}

        {step === 1 && (
          <Card title={t('projects.step.details')} subtitle={t('projects.detailsIntro')}>
            <div className="form-grid">
              <Field label={t('projects.purpose')}>
                <select required value={form.purposeId} onChange={set('purposeId')}>
                  <option value="">—</option>
                  {options('purposes')}
                </select>
              </Field>
              <Field label={t('projects.realEstateType')}>
                <select required value={form.realEstateTypeId} onChange={set('realEstateTypeId')}>
                  <option value="">—</option>
                  {options('real-estate-types')}
                </select>
              </Field>
              <Field label={t('projects.urgency')}>
                <select value={form.urgencyId} onChange={set('urgencyId')}>
                  {config.list('urgencies').map((r) => (
                    <option key={r.id} value={r.isDefault ? '' : r.id}>
                      {label(r.label)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('projects.reference')} hint={t('projects.referenceHint')}>
                <input value={form.reference} onChange={set('reference')} />
              </Field>
              <div className="form-grid-full">
                <Field label={t('projects.accessNotes')} hint={t('projects.accessNotesHint')}>
                  <textarea rows={3} value={form.accessNotes} onChange={set('accessNotes')} />
                </Field>
              </div>
              <fieldset className="form-grid-full checkbox-group">
                <legend className="field-label">{t('restriction.title')}</legend>
                <p className="field-hint">{t('restriction.intro')}</p>
                <RestrictionEditor value={restriction} onChange={setRestriction} />
              </fieldset>
            </div>
          </Card>
        )}

        {step === 2 && (
          <Card title={t('projects.step.summary')} subtitle={t('projects.summaryIntro')}>
            <div className="two-columns">
              <div className="summary-boxes">
                <SummaryBox title={t('projects.step.address')} onEdit={() => setStep(0)}>
                  <div>{formatAddress(address)}</div>
                  {!location && <div className="alert alert-warning">{t('projects.noLocation')}</div>}
                </SummaryBox>
                <SummaryBox title={t('projects.step.details')} onEdit={() => setStep(1)}>
                  <dl className="summary-list">
                    <dt>{t('projects.purpose')}</dt>
                    <dd>{nameOf('purposes', form.purposeId)}</dd>
                    <dt>{t('projects.realEstateType')}</dt>
                    <dd>{nameOf('real-estate-types', form.realEstateTypeId)}</dd>
                    <dt>{t('projects.urgency')}</dt>
                    <dd>{nameOf('urgencies', form.urgencyId)}</dd>
                    <dt>{t('projects.reference')}</dt>
                    <dd>{form.reference || '—'}</dd>
                    <dt>{t('projects.accessNotes')}</dt>
                    <dd>{form.accessNotes || '—'}</dd>
                    <dt>{t('restriction.title')}</dt>
                    <dd>{describe(restriction) ?? t('restriction.any')}</dd>
                  </dl>
                </SummaryBox>
              </div>
              {location && <MapView markers={pin} className="map-tall" />}
            </div>
          </Card>
        )}

        <ErrorMessage error={create.error} />
        <div className="wizard-nav">
          {step === 0 ? (
            <Button onClick={() => navigate('/projects')}>{t('common.cancel')}</Button>
          ) : (
            <Button onClick={() => setStep(step - 1)}>← {t('common.previous')}</Button>
          )}
          <Button type="submit" variant="primary" busy={create.isPending}>
            {last ? t('projects.create') : `${t('common.next')} →`}
          </Button>
        </div>
      </form>
    </section>
  );
}

function SummaryBox({ title, onEdit, children }: { title: string; onEdit: () => void; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="summary-box">
      <div className="summary-box-header">
        <h3>{title}</h3>
        <Button variant="link" onClick={onEdit} aria-label={`${t('common.edit')}: ${title}`}>
          {t('common.edit')}
        </Button>
      </div>
      {children}
    </div>
  );
}
