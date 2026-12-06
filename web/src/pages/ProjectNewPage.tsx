import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { LatLng, Project } from '../api/types';
import { MapView } from '../components/MapView';
import { Button, ErrorMessage, Field } from '../components/ui';
import { useI18n } from '../i18n/i18n-context';

export function ProjectNewPage() {
  const { t, label } = useI18n();
  const config = useConfig();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ street: '', houseNumber: '', box: '', postalCode: '', city: '', reference: '', purposeId: '', realEstateTypeId: '', urgencyId: '', accessNotes: '' });
  const [location, setLocation] = useState<LatLng | null>(null);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const create = useMutation({
    mutationFn: () =>
      api.post<{ id: string } & Project>('/projects', {
        street: form.street,
        houseNumber: form.houseNumber,
        box: form.box || null,
        postalCode: form.postalCode,
        city: form.city,
        reference: form.reference || null,
        purposeId: form.purposeId,
        realEstateTypeId: form.realEstateTypeId,
        ...(form.urgencyId && { urgencyId: form.urgencyId }),
        accessNotes: form.accessNotes || null,
        location,
      }),
    onSuccess: (project) => {
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      navigate(`/projects/${project.id}`);
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };

  return (
    <section>
      <div className="page-header">
        <h1>{t('projects.new')}</h1>
      </div>
      <form onSubmit={submit} className="two-columns">
        <div className="stack">
          <div className="row">
            <Field label={t('address.street')}>
              <input required value={form.street} onChange={set('street')} autoComplete="address-line1" />
            </Field>
            <Field label={t('address.number')}>
              <input required value={form.houseNumber} onChange={set('houseNumber')} className="narrow" />
            </Field>
            <Field label={t('address.box')}>
              <input value={form.box} onChange={set('box')} className="narrow" />
            </Field>
          </div>
          <div className="row">
            <Field label={t('address.postalCode')}>
              <input required value={form.postalCode} onChange={set('postalCode')} className="narrow" autoComplete="postal-code" />
            </Field>
            <Field label={t('address.city')}>
              <input required value={form.city} onChange={set('city')} autoComplete="address-level2" />
            </Field>
          </div>
          <Field label={t('projects.purpose')}>
            <select required value={form.purposeId} onChange={set('purposeId')}>
              <option value="">—</option>
              {config.list('purposes').map((r) => (
                <option key={r.id} value={r.id}>
                  {label(r.label)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('projects.realEstateType')}>
            <select required value={form.realEstateTypeId} onChange={set('realEstateTypeId')}>
              <option value="">—</option>
              {config.list('real-estate-types').map((r) => (
                <option key={r.id} value={r.id}>
                  {label(r.label)}
                </option>
              ))}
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
          <Field label={t('projects.reference')}>
            <input value={form.reference} onChange={set('reference')} />
          </Field>
          <Field label={t('projects.accessNotes')} hint={t('projects.accessNotesHint')}>
            <textarea rows={3} value={form.accessNotes} onChange={set('accessNotes')} />
          </Field>
        </div>
        <div className="stack">
          <Field label={t('projects.location')} hint={location ? `${location.lat}, ${location.lng}` : t('projects.locationHint')}>
            <MapView onPick={setLocation} markers={location ? [{ position: location, kind: 'pin' }] : []} className="map-tall" />
          </Field>
          <ErrorMessage error={create.error} />
          <div className="actions">
            <Button onClick={() => navigate(-1)}>{t('common.cancel')}</Button>
            <Button type="submit" variant="primary" busy={create.isPending}>
              {t('projects.create')}
            </Button>
          </div>
        </div>
      </form>
    </section>
  );
}
