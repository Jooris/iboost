import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import type { Invoice, UninvoicedJob } from '../api/types';
import { InvoiceLines, InvoiceStatusChip, UninvoicedTable } from '../components/InvoiceView';
import { Empty, ErrorMessage, Loading } from '../components/ui';
import { euros } from '../format';
import { useI18n } from '../i18n/i18n-context';

/** For the immo company: approved work still to be invoiced, and the invoices so far. */
export function InvoicesPage() {
  const { t, date } = useI18n();
  const pending = useQuery({ queryKey: ['invoices', 'uninvoiced'], queryFn: () => api.get<UninvoicedJob[]>('/invoices/uninvoiced') });
  const invoices = useQuery({ queryKey: ['invoices', 'list'], queryFn: () => api.get<Invoice[]>('/invoices') });
  const [open, setOpen] = useState<string | null>(null);
  const day = (d: string | null) => (d ? date(d, { day: 'numeric', month: 'short', year: 'numeric' }) : '');

  return (
    <section className="readable">
      <div className="page-header">
        <h1>{t('invoices.title')}</h1>
      </div>

      <section aria-labelledby="pending-heading">
        <h2 id="pending-heading">{t('invoices.pending')}</h2>
        <p className="muted">{t('invoices.pendingIntro')}</p>
        <ErrorMessage error={pending.error} />
        {pending.isPending ? <Loading /> : (pending.data ?? []).length === 0 ? <Empty>{t('invoices.nothingPending')}</Empty> : <UninvoicedTable jobs={pending.data!} />}
      </section>

      <section aria-labelledby="past-heading">
        <h2 id="past-heading">{t('invoices.past')}</h2>
        <ErrorMessage error={invoices.error} />
        {invoices.isPending ? (
          <Loading />
        ) : (invoices.data ?? []).length === 0 ? (
          <Empty>{t('invoices.none')}</Empty>
        ) : (
          <ul className="plain invoice-list">
            {invoices.data!.map((inv) => (
              <li key={inv.id} className="card">
                <button type="button" className="row-link invoice-head" aria-expanded={open === inv.id} onClick={() => setOpen(open === inv.id ? null : inv.id)}>
                  <strong>{t('invoices.number', { n: inv.number ?? '' })}</strong>
                  <span className="muted">
                    {t('invoices.period', { from: day(inv.periodStart), to: day(inv.periodEnd) })} · {t('invoices.jobs', { n: inv.jobCount })}
                  </span>
                  <span className="muted">{inv.dueDate && t('invoices.due', { date: day(inv.dueDate) })}</span>
                  <InvoiceStatusChip invoice={inv} />
                  <span className="price">{euros(inv.totalCents)}</span>
                </button>
                {open === inv.id && <InvoiceLines id={inv.id} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
