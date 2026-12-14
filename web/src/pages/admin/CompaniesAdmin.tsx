import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api/client';
import type { Company, Locale } from '../../api/types';
import { useUser } from '../../auth/auth-context';
import { AddressFields } from '../../components/AddressFields';
import { addressOf, emptyAddress } from '../../components/address';
import { Checkbox, SelectInput, TextInput } from '../../components/form';
import { useFormState } from '../../components/form-state';
import { Button, Chip, Dialog, Empty, ErrorMessage, Field, Loading } from '../../components/ui';
import { formatAddress } from '../../format';
import { useI18n } from '../../i18n/i18n-context';
import { TransferCard } from '../../components/TransferCard';

const LOCALES = [
  { value: 'nl' as Locale, label: 'Nederlands' },
  { value: 'fr' as Locale, label: 'Français' },
  { value: 'en' as Locale, label: 'English' },
];

export function CompaniesAdmin() {
  const me = useUser();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const companies = useQuery({ queryKey: ['companies'], queryFn: () => api.get<Company[]>('/immo-companies') });
  const [editing, setEditing] = useState<Company | 'new' | null>(null);
  const isAdmin = me.role === 'ADMIN';

  return (
    <section>
      <div className="page-header">
        <h1>{t('admin.companies')}</h1>
        {isAdmin && (
          <Button variant="primary" onClick={() => setEditing('new')}>
            {t('companies.new')}
          </Button>
        )}
      </div>
      <ErrorMessage error={companies.error} />
      {companies.isPending ? (
        <Loading />
      ) : (companies.data ?? []).length === 0 ? (
        <Empty>{t('common.none')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('companies.name')}</th>
                <th>{t('projects.address')}</th>
                <th>{t('companies.vat')}</th>
                <th>{t('common.status')}</th>
              </tr>
            </thead>
            <tbody>
              {(companies.data ?? []).map((c) => (
                <tr key={c.id} className={c.active ? '' : 'inactive'}>
                  <td>
                    <button type="button" className="row-link name-with-swatch" onClick={() => setEditing(c)}>
                      {c.brandColor && <span className="swatch" style={{ background: c.brandColor }} />} {c.name}
                    </button>
                  </td>
                  <td>{formatAddress(c)}</td>
                  <td>{c.vatNumber && <code>{c.vatNumber}</code>}</td>
                  <td>{c.active ? <Chip tone="on">{t('common.active')}</Chip> : <Chip tone="off">{t('common.inactive')}</Chip>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <CompanyDialog
          company={editing === 'new' ? null : editing}
          brandingOnly={!isAdmin}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            queryClient.invalidateQueries({ queryKey: ['companies'] });
          }}
        />
      )}
      <TransferCard section="companies" />
    </section>
  );
}

function CompanyDialog({ company, brandingOnly, onClose, onSaved }: { company: Company | null; brandingOnly: boolean; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const { values: v, set } = useFormState({
    name: company?.name ?? '',
    vatNumber: company?.vatNumber ?? '',
    address: company ? addressOf(company) : emptyAddress(),
    billingEmail: company?.billingEmail ?? '',
    logoUrl: company?.logoUrl ?? '',
    brandColor: company?.brandColor ?? '',
    defaultLocale: company?.defaultLocale ?? ('nl' as Locale),
    active: company?.active ?? true,
  });
  const branding = { billingEmail: v.billingEmail || null, logoUrl: v.logoUrl || null, brandColor: v.brandColor || null, defaultLocale: v.defaultLocale };
  const body = brandingOnly ? branding : { name: v.name, vatNumber: v.vatNumber || null, ...v.address, ...branding, ...(company && { active: v.active }) };
  const save = useMutation({
    mutationFn: () => (company ? api.patch(`/immo-companies/${company.id}`, body) : api.post('/immo-companies', body)),
    onSuccess: onSaved,
  });

  return (
    <Dialog title={company?.name ?? t('companies.new')} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {!brandingOnly && (
          <>
            <TextInput label={t('companies.name')} value={v.name} onChange={(x) => set('name', x)} required />
            <TextInput label={t('companies.vat')} value={v.vatNumber} onChange={(x) => set('vatNumber', x)} placeholder="BE0123456789" />
            <AddressFields value={v.address} onChange={(a) => set('address', a)} />
          </>
        )}
        <h4 className="dialog-section">{t('companies.branding')}</h4>
        <TextInput label={t('companies.billingEmail')} type="email" value={v.billingEmail} onChange={(x) => set('billingEmail', x)} />
        <TextInput label={t('companies.logoUrl')} type="url" value={v.logoUrl} onChange={(x) => set('logoUrl', x)} placeholder="https://" hint={t('companies.logoHint')} />
        <div className="row">
          <Field label={t('companies.brandColor')}>
            <input type="color" value={v.brandColor || '#15803d'} onChange={(e) => set('brandColor', e.target.value)} className="color" />
          </Field>
          <SelectInput label={t('companies.defaultLocale')} value={v.defaultLocale} onChange={(x) => x && set('defaultLocale', x)} options={LOCALES} required />
        </div>
        {!brandingOnly && company && <Checkbox label={t('common.active')} checked={v.active} onChange={(x) => set('active', x)} />}
        <ErrorMessage error={save.error} />
        <div className="actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={save.isPending}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
