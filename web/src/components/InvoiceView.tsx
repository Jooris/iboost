import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { Invoice, InvoiceDetail, InvoiceStatus, UninvoicedJob } from '../api/types';
import { today } from '../dates';
import { euros, formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';
import { PriceTag } from './JobPriceView';
import { Chip, ErrorMessage, Loading } from './ui';

const TONE: Record<InvoiceStatus, 'on' | 'off' | 'wait'> = { DRAFT: 'wait', ISSUED: 'wait', PAID: 'on', CANCELLED: 'off' };

export function InvoiceStatusChip({ invoice }: { invoice: Pick<Invoice, 'status' | 'dueDate'> }) {
  const { t } = useI18n();
  const overdue = invoice.status === 'ISSUED' && invoice.dueDate !== null && invoice.dueDate < today();
  return <Chip tone={overdue ? 'off' : TONE[invoice.status]}>{overdue ? t('invoices.overdue') : t(`invoices.status.${invoice.status}`)}</Chip>;
}

/** An invoice's lines, grouped per job, with its totals. `onRemoveJob` offers taking a job off (drafts). */
export function InvoiceLines({ id, onRemoveJob, removing }: { id: string; onRemoveJob?: (jobId: string) => void; removing?: string | null }) {
  const { t, date } = useI18n();
  const invoice = useQuery({ queryKey: ['invoice', id], queryFn: () => api.get<InvoiceDetail>(`/invoices/${id}`) });
  if (invoice.isPending) return <Loading />;
  if (!invoice.data) return <ErrorMessage error={invoice.error} />;
  const inv = invoice.data;
  return (
    <div className="table-wrap">
      <table className="table invoice-lines">
        <thead>
          <tr>
            <th>{t('invoices.date')}</th>
            <th>{t('invoices.description')}</th>
            <th className="num">{t('invoices.quantity')}</th>
            <th className="num">{t('invoices.unitPrice')}</th>
            <th className="num">{t('invoices.amount')}</th>
            {onRemoveJob && <th aria-label={t('common.remove')} />}
          </tr>
        </thead>
        <tbody>
          {inv.lines.map((l) => {
            const work = l.itemId === null;
            return (
              <tr key={l.id} className={work ? 'work-line' : 'material-line'}>
                <td>{work && l.plannedDate ? date(l.plannedDate, { day: 'numeric', month: 'short', year: 'numeric' }) : ''}</td>
                <td>
                  {work && l.projectId ? <Link to={`/projects/${l.projectId}`}>{l.description}</Link> : <span className="indent">{l.description}</span>}
                  {l.surchargePercent > 0 && <span className="muted small-text"> · {t('price.surcharge', { n: l.surchargePercent })}</span>}
                </td>
                <td className="num">{l.quantity}</td>
                <td className="num">{euros(l.unitPriceCents)}</td>
                <td className="num">{euros(l.lineTotalCents)}</td>
                {onRemoveJob && (
                  <td>
                    {work && l.jobId && (
                      <button type="button" className="row-link danger" disabled={removing === l.jobId} onClick={() => onRemoveJob(l.jobId!)}>
                        {t('common.remove')}
                      </button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <InvoiceTotals invoice={inv} span={onRemoveJob ? 5 : 4} />
        </tfoot>
      </table>
    </div>
  );
}

function InvoiceTotals({ invoice, span }: { invoice: Invoice; span: number }) {
  const { t } = useI18n();
  return (
    <>
      <tr>
        <td colSpan={span - 1}>{t('invoices.subtotal')}</td>
        <td className="num">{euros(invoice.subtotalCents)}</td>
      </tr>
      <tr>
        <td colSpan={span - 1}>{t('invoices.vat')}</td>
        <td className="num">{euros(invoice.vatCents)}</td>
      </tr>
      <tr>
        <th colSpan={span - 1}>{t('invoices.total')}</th>
        <th className="num">{euros(invoice.totalCents)}</th>
      </tr>
    </>
  );
}

/**
 * Accepted jobs not yet invoiced, with their price. With `selected`, each gets a checkbox
 * (for drafting an invoice); jobs without a price can't be chosen.
 */
export function UninvoicedTable({
  jobs,
  selected,
  onToggle,
}: {
  jobs: UninvoicedJob[];
  selected?: Set<string>;
  onToggle?: (id: string, on: boolean) => void;
}) {
  const { t, label, date } = useI18n();
  const config = useConfig();
  const counted = selected ? jobs.filter((j) => selected.has(j.id)) : jobs;
  const total = counted.reduce((sum, j) => sum + j.price.totalCents, 0);
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {selected && <th aria-label={t('invoices.include')} />}
            <th>{t('invoices.date')}</th>
            <th>{t('invoices.job')}</th>
            <th>{t('invoices.address')}</th>
            <th className="num">{t('invoices.amount')}</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((j) => {
            const title = `${label(config.row('job-types', j.typeId)?.label)} · ${label(config.row('advertisement-types', j.advertisementTypeId)?.label)}`;
            const unpriced = j.price.workCents === null;
            return (
              <tr key={j.id}>
                {selected && (
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`${title}, ${formatAddress(j.address)}`}
                      checked={selected.has(j.id)}
                      disabled={unpriced}
                      onChange={(e) => onToggle?.(j.id, e.target.checked)}
                    />
                  </td>
                )}
                <td>{date(j.day, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                <td>
                  <Link to={`/jobs/${j.id}`}>{title}</Link>
                </td>
                <td>
                  <Link to={`/projects/${j.projectId}`}>{formatAddress(j.address)}</Link>
                  {j.reference && <span className="muted small-text"> · {j.reference}</span>}
                </td>
                <td className="num">
                  <PriceTag price={j.price} />
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th colSpan={selected ? 4 : 3}>{t('invoices.totalExclVat', { n: counted.length })}</th>
            <th className="num">{euros(total)}</th>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
