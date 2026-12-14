import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../../api/client';
import { useConfig } from '../../api/config';
import type { Company, InvoiceDetail, InvoicingCounts, PriceListEntry, UninvoicedJob } from '../../api/types';
import { Checkbox, NumberInput, SelectInput, TextInput } from '../../components/form';
import { useLabelled } from '../../components/form-state';
import { UninvoicedTable } from '../../components/InvoiceView';
import { Button, Dialog, Empty, ErrorMessage, Loading, Tile } from '../../components/ui';
import { today } from '../../dates';
import { euros } from '../../format';
import { useI18n } from '../../i18n/i18n-context';
import { InvoiceDialog, InvoiceListView, LateView, PaymentsView, ToInvoiceView } from './InvoicingViews';
import { TransferCard } from '../../components/TransferCard';

const useCompanies = () => useQuery({ queryKey: ['companies'], queryFn: () => api.get<Company[]>('/immo-companies') });

// ---------------------------------------------------------------- price list

/** What each kind of work costs per advertisement type: ImmoBoost's default, or a company's own. */
export function PricingAdmin() {
  const { t, label, date } = useI18n();
  const config = useConfig();
  const queryClient = useQueryClient();
  const companies = useCompanies();
  const [owner, setOwner] = useState<string | null>(null);
  const [editing, setEditing] = useState<PriceListEntry | 'new' | null>(null);
  const prices = useQuery({ queryKey: ['price-list'], queryFn: () => api.get<PriceListEntry[]>('/price-list') });
  const company = (id: string | null) => (id ? (companies.data?.find((c) => c.id === id)?.name ?? '') : t('pricing.default'));
  const shown = (prices.data ?? []).filter((p) => !owner || (owner === 'default' ? p.immoCompanyId === null : p.immoCompanyId === owner));
  const day = (d: string | null) => (d ? date(d, { day: 'numeric', month: 'short', year: 'numeric' }) : '');

  return (
    <section>
      <div className="page-header">
        <h1>{t('admin.pricing')}</h1>
        <Button variant="primary" onClick={() => setEditing('new')}>
          {t('common.add')}
        </Button>
      </div>
      <p className="muted">{t('pricing.intro')}</p>
      <div className="toolbar filters">
        <SelectInput
          label={t('pricing.company')}
          value={owner}
          onChange={setOwner}
          empty={t('common.all')}
          options={[{ value: 'default', label: t('pricing.default') }, ...(companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))]}
        />
      </div>
      <ErrorMessage error={prices.error} />
      {prices.isPending ? (
        <Loading />
      ) : shown.length === 0 ? (
        <Empty>{t('common.none')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('pricing.jobType')}</th>
                <th>{t('pricing.advertisementType')}</th>
                <th>{t('pricing.company')}</th>
                <th>{t('pricing.validity')}</th>
                <th className="num">{t('pricing.price')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id}>
                  <td>
                    <button type="button" className="row-link" onClick={() => setEditing(p)}>
                      {label(config.row('job-types', p.jobTypeId)?.label)}
                    </button>
                  </td>
                  <td>{label(config.row('advertisement-types', p.advertisementTypeId)?.label)}</td>
                  <td>{company(p.immoCompanyId)}</td>
                  <td>{p.validTo ? t('pricing.fromTo', { from: day(p.validFrom), to: day(p.validTo) }) : t('pricing.from', { from: day(p.validFrom) })}</td>
                  <td className="num">{euros(p.priceCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <PriceDialog
          entry={editing === 'new' ? null : editing}
          companies={companies.data ?? []}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            queryClient.invalidateQueries({ queryKey: ['price-list'] });
          }}
        />
      )}
      <TransferCard section="pricing" />
    </section>
  );
}

function PriceDialog({ entry, companies, onClose, onSaved }: { entry: PriceListEntry | null; companies: Company[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const config = useConfig();
  const labelled = useLabelled();
  const [v, setV] = useState({
    immoCompanyId: entry?.immoCompanyId ?? null,
    jobTypeId: entry?.jobTypeId ?? null,
    advertisementTypeId: entry?.advertisementTypeId ?? null,
    price: entry ? entry.priceCents / 100 : null,
    validFrom: entry?.validFrom ?? today(),
    validTo: entry?.validTo ?? '',
  });
  const set = <K extends keyof typeof v>(k: K, x: (typeof v)[K]) => setV((old) => ({ ...old, [k]: x }));
  const save = useMutation({
    mutationFn: () => {
      const body = {
        immoCompanyId: v.immoCompanyId,
        jobTypeId: v.jobTypeId,
        advertisementTypeId: v.advertisementTypeId,
        priceCents: Math.round((v.price ?? 0) * 100),
        validFrom: v.validFrom,
        validTo: v.validTo || null,
      };
      return entry ? api.patch(`/price-list/${entry.id}`, body) : api.post('/price-list', body);
    },
    onSuccess: onSaved,
  });
  const remove = useMutation({ mutationFn: () => api.delete(`/price-list/${entry!.id}`), onSuccess: onSaved });

  return (
    <Dialog title={entry ? t('pricing.edit') : t('common.add')} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <SelectInput
          label={t('pricing.company')}
          value={v.immoCompanyId}
          onChange={(x) => set('immoCompanyId', x)}
          empty={t('pricing.default')}
          options={companies.map((c) => ({ value: c.id, label: c.name }))}
          hint={t('pricing.companyHint')}
        />
        <div className="row">
          <SelectInput label={t('pricing.jobType')} value={v.jobTypeId} onChange={(x) => set('jobTypeId', x)} required options={labelled(config.list('job-types'))} />
          <SelectInput
            label={t('pricing.advertisementType')}
            value={v.advertisementTypeId}
            onChange={(x) => set('advertisementTypeId', x)}
            required
            options={labelled(config.list('advertisement-types'))}
          />
        </div>
        <NumberInput label={t('pricing.priceExclVat')} value={v.price} onChange={(x) => set('price', x)} required min={0} step={0.01} />
        <div className="row">
          <TextInput label={t('pricing.validFrom')} type="date" value={v.validFrom} onChange={(x) => set('validFrom', x)} required />
          <TextInput label={t('pricing.validTo')} type="date" value={v.validTo} onChange={(x) => set('validTo', x)} hint={t('pricing.validToHint')} />
        </div>
        <ErrorMessage error={save.error ?? remove.error} />
        <div className="actions">
          {entry && (
            <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate()}>
              {t('common.remove')}
            </Button>
          )}
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={save.isPending}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- invoices

const VIEWS = ['uninvoiced', 'all', 'unpaid', 'late', 'deviating', 'payments'] as const;
type View = (typeof VIEWS)[number];
const ICONS: Record<View, string> = { uninvoiced: '🧺', all: '🧾', unpaid: '⏳', late: '⏰', deviating: '⚖️', payments: '🏦' };

/**
 * ImmoBoost's invoicing, one view at a time (in the address, so it can be linked): approved work
 * still to invoice per customer, all invoices, unpaid ones, late ones with their reminders,
 * deviating payments, and incoming payments.
 */
export function InvoicingAdmin() {
  const { t } = useI18n();
  const companies = useCompanies();
  const config = useConfig();
  const [params, setParams] = useSearchParams();
  const view: View = (VIEWS as readonly string[]).includes(params.get('view') ?? '') ? (params.get('view') as View) : 'uninvoiced';
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const counts = useQuery({ queryKey: ['invoices', 'counts'], queryFn: () => api.get<InvoicingCounts>('/invoices/counts') });
  const intervalDays = Number(config.data?.settings?.reminderIntervalDays ?? 14);
  const list = companies.data ?? [];
  const value = (v: View) => {
    const c = counts.data;
    if (!c) return '…';
    switch (v) {
      case 'uninvoiced':
        return c.uninvoiced;
      case 'all':
        return c.invoices;
      case 'unpaid':
        return euros(c.unpaidCents);
      case 'late':
        return c.late;
      case 'deviating':
        return c.deviating;
      case 'payments':
        return c.unmatchedPayments;
    }
  };
  const attention = (v: View) => !!counts.data && ((v === 'late' && counts.data.late > 0) || (v === 'deviating' && counts.data.deviating > 0) || (v === 'payments' && counts.data.unmatchedPayments > 0));

  return (
    <section>
      <div className="page-header">
        <h1>{t('admin.invoicing')}</h1>
        <Button variant="primary" onClick={() => setCreating(true)}>
          {t('invoices.new')}
        </Button>
      </div>
      <nav className="tiles" aria-label={t('invoicing.views')}>
        {VIEWS.map((v) => (
          <Tile
            key={v}
            icon={ICONS[v]}
            label={t(`invoicing.view.${v}`)}
            value={value(v)}
            active={view === v}
            attention={attention(v)}
            onClick={() => setParams(v === 'uninvoiced' ? {} : { view: v }, { replace: true })}
          />
        ))}
      </nav>
      {view === 'uninvoiced' && <ToInvoiceView companies={list} onOpen={setOpen} />}
      {(view === 'all' || view === 'unpaid' || view === 'deviating') && <InvoiceListView key={view} view={view} companies={list} onOpen={setOpen} />}
      {view === 'late' && <LateView companies={list} intervalDays={intervalDays} onOpen={setOpen} />}
      {view === 'payments' && <PaymentsView onOpen={setOpen} />}
      {creating && (
        <NewInvoiceDialog
          companies={list}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            setOpen(id);
          }}
        />
      )}
      {open && <InvoiceDialog id={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

/** Pick a company, then its approved work not on an invoice yet: all ticked, untick what waits. */
function NewInvoiceDialog({ companies, onClose, onCreated }: { companies: Company[]; onClose: () => void; onCreated: (id: string) => void }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [left, setLeft] = useState<Set<string>>(new Set());
  const [showUnpriced, setShowUnpriced] = useState(false);
  const billable = useQuery({
    queryKey: ['invoices', 'uninvoiced', companyId],
    queryFn: () => api.get<UninvoicedJob[]>(`/invoices/uninvoiced?immoCompanyId=${companyId}`),
    enabled: !!companyId,
  });
  const free = (billable.data ?? []).filter((j) => !j.draftInvoiceId);
  const onDraft = (billable.data ?? []).length - free.length;
  const priced = free.filter((j) => j.price.workCents !== null);
  const unpriced = free.length - priced.length;
  const selected = new Set(priced.filter((j) => !left.has(j.id)).map((j) => j.id));
  const create = useMutation({
    mutationFn: () => api.post<InvoiceDetail>('/invoices', { immoCompanyId: companyId, jobIds: [...selected] }),
    onSuccess: (inv) => {
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      onCreated(inv.id);
    },
  });

  return (
    <Dialog title={t('invoices.new')} open onClose={onClose}>
      <div className="stack wide-dialog">
        <SelectInput
          label={t('pricing.company')}
          value={companyId}
          onChange={(x) => {
            setCompanyId(x);
            setLeft(new Set());
          }}
          required
          options={companies.map((c) => ({ value: c.id, label: c.name }))}
        />
        {companyId &&
          (billable.isPending ? (
            <Loading />
          ) : free.length === 0 ? (
            <Empty>{t('invoices.nothingToInvoice')}</Empty>
          ) : (
            <>
              <p className="muted">{t('invoices.pickJobs')}</p>
              {unpriced > 0 && (
                <>
                  <p className="alert alert-warning">{t('invoices.unpricedWarning', { n: unpriced })}</p>
                  <Checkbox label={t('invoicing.showUnpriced', { n: unpriced })} checked={showUnpriced} onChange={setShowUnpriced} />
                </>
              )}
              <UninvoicedTable
                jobs={showUnpriced ? free : priced}
                selected={selected}
                onToggle={(id, on) =>
                  setLeft((old) => {
                    const next = new Set(old);
                    if (on) next.delete(id);
                    else next.add(id);
                    return next;
                  })
                }
              />
            </>
          ))}
        {onDraft > 0 && <p className="muted small-text">{t('invoices.onOtherDraft', { n: onDraft })}</p>}
        <ErrorMessage error={billable.error ?? create.error} />
        <div className="actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={selected.size === 0} busy={create.isPending} onClick={() => create.mutate()}>
            {t('invoices.createDraft', { n: selected.size })}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
