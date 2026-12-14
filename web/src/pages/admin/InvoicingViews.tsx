import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api } from '../../api/client';
import type { Company, Invoice, InvoiceDetail, InvoiceReminder, InvoiceStatus, Payment, PaymentImport, PaymentMatch, StatementImport, UninvoicedJob } from '../../api/types';
import { Checkbox, NumberInput, SelectInput, TextInput } from '../../components/form';
import { InvoiceLines, InvoiceStatusChip, UninvoicedTable } from '../../components/InvoiceView';
import { Button, Chip, Dialog, Empty, ErrorMessage, Field, Loading } from '../../components/ui';
import { addDays, today } from '../../dates';
import { euros, structuredReference } from '../../format';
import { useI18n } from '../../i18n/i18n-context';

const useDay = () => {
  const { date } = useI18n();
  return (d: string | null | undefined) => (d ? date(d.slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' }) : '');
};

/** Whole days from one calendar date to another. */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

const invalidateInvoicing = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries({ queryKey: ['invoices'] });
  queryClient.invalidateQueries({ queryKey: ['invoice'] });
  queryClient.invalidateQueries({ queryKey: ['payments'] });
};

// ---------------------------------------------------------------- to invoice

/**
 * Per customer, collapsible: accepted work on no invoice yet. Work without a price is hidden
 * unless asked for; each customer's ticked work becomes a draft in one click.
 */
export function ToInvoiceView({ companies, onOpen }: { companies: Company[]; onOpen: (id: string) => void }) {
  const { t } = useI18n();
  const [showUnpriced, setShowUnpriced] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const jobs = useQuery({ queryKey: ['invoices', 'uninvoiced', 'all'], queryFn: () => api.get<UninvoicedJob[]>('/invoices/uninvoiced') });
  const all = jobs.data ?? [];
  const unpriced = all.filter((j) => j.price.workCents === null).length;
  const shown = showUnpriced ? all : all.filter((j) => j.price.workCents !== null);
  const byCompany = new Map<string, UninvoicedJob[]>();
  for (const j of shown) byCompany.set(j.immoCompanyId, [...(byCompany.get(j.immoCompanyId) ?? []), j]);
  const name = (id: string) => companies.find((c) => c.id === id)?.name ?? '…';
  const groups = [...byCompany].sort(([a], [b]) => name(a).localeCompare(name(b)));
  const toggle = (id: string) =>
    setOpen((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <section aria-labelledby="to-invoice-heading">
      <h2 id="to-invoice-heading" className="visually-hidden">
        {t('invoicing.view.uninvoiced')}
      </h2>
      <div className="toolbar filters">
        <Checkbox label={t('invoicing.showUnpriced', { n: unpriced })} checked={showUnpriced} onChange={setShowUnpriced} />
        {groups.length > 1 && (
          <>
            <Button className="small" onClick={() => setOpen(new Set(groups.map(([id]) => id)))}>
              {t('invoicing.expandAll')}
            </Button>
            <Button className="small" onClick={() => setOpen(new Set())}>
              {t('invoicing.collapseAll')}
            </Button>
          </>
        )}
      </div>
      <ErrorMessage error={jobs.error} />
      {jobs.isPending ? (
        <Loading />
      ) : groups.length === 0 ? (
        <Empty>{t('invoicing.nothingUninvoiced')}</Empty>
      ) : (
        <ul className="plain invoice-list">
          {groups.map(([companyId, list]) => (
            <CompanyGroup key={companyId} name={name(companyId)} companyId={companyId} jobs={list} open={open.has(companyId)} onToggle={() => toggle(companyId)} onCreated={onOpen} />
          ))}
        </ul>
      )}
    </section>
  );
}

function CompanyGroup({ name, companyId, jobs, open, onToggle, onCreated }: { name: string; companyId: string; jobs: UninvoicedJob[]; open: boolean; onToggle: () => void; onCreated: (id: string) => void }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [left, setLeft] = useState<Set<string>>(new Set());
  const free = jobs.filter((j) => !j.draftInvoiceId);
  const onDraft = jobs.length - free.length;
  const selected = new Set(free.filter((j) => j.price.workCents !== null && !left.has(j.id)).map((j) => j.id));
  const total = jobs.reduce((sum, j) => sum + j.price.totalCents, 0);
  const create = useMutation({
    mutationFn: () => api.post<InvoiceDetail>('/invoices', { immoCompanyId: companyId, jobIds: [...selected] }),
    onSuccess: (inv) => {
      invalidateInvoicing(queryClient);
      onCreated(inv.id);
    },
  });
  return (
    <li className="card">
      <button type="button" className="row-link invoice-head" aria-expanded={open} onClick={onToggle}>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        <strong>{name}</strong>
        <span className="muted">{t('invoices.jobs', { n: jobs.length })}</span>
        {onDraft > 0 && <Chip tone="wait">{t('invoicing.onDraftCount', { n: onDraft })}</Chip>}
        <span className="price">{euros(total)}</span>
      </button>
      {open && (
        <div className="stack invoice-group-body">
          {free.length > 0 && (
            <UninvoicedTable
              jobs={free}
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
          )}
          {onDraft > 0 && <p className="muted small-text">{t('invoices.onOtherDraft', { n: onDraft })}</p>}
          <ErrorMessage error={create.error} />
          {free.length > 0 && (
            <div className="actions">
              <Button variant="primary" disabled={selected.size === 0} busy={create.isPending} onClick={() => create.mutate()}>
                {t('invoices.createDraft', { n: selected.size })}
              </Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

// ---------------------------------------------------------------- invoice lists

export type ListView = 'all' | 'unpaid' | 'deviating';

/** Invoices of a view, with a filter per customer (also by clicking a customer's name). */
export function InvoiceListView({ view, companies, onOpen }: { view: ListView; companies: Company[]; onOpen: (id: string) => void }) {
  const { t } = useI18n();
  const day = useDay();
  const [status, setStatus] = useState<InvoiceStatus | null>(null);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const params = new URLSearchParams();
  if (view === 'all' && status) params.set('status', status);
  if (view !== 'all') params.set('view', view);
  if (companyId) params.set('immoCompanyId', companyId);
  const invoices = useQuery({ queryKey: ['invoices', 'list', params.toString()], queryFn: () => api.get<Invoice[]>(`/invoices?${params}`) });
  const list = invoices.data ?? [];
  const statuses: InvoiceStatus[] = ['DRAFT', 'ISSUED', 'PAID'];
  const sum = (f: (i: Invoice) => number) => list.reduce((s, i) => s + f(i), 0);
  const issued = list.filter((i) => i.status !== 'DRAFT');

  return (
    <section>
      <div className="toolbar filters">
        {view === 'all' && (
          <SelectInput label={t('common.status')} value={status} onChange={setStatus} empty={t('common.all')} options={statuses.map((s) => ({ value: s, label: t(`invoices.status.${s}`) }))} />
        )}
        <SelectInput label={t('pricing.company')} value={companyId} onChange={setCompanyId} empty={t('common.all')} options={companies.map((c) => ({ value: c.id, label: c.name }))} />
        {view === 'deviating' && <p className="toolbar-note muted">{t('invoicing.deviatingIntro')}</p>}
      </div>
      <ErrorMessage error={invoices.error} />
      {invoices.isPending ? (
        <Loading />
      ) : list.length === 0 ? (
        <Empty>{view === 'all' ? t('invoices.none') : t('invoicing.noneInView')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('invoices.numberHead')}</th>
                <th>{t('pricing.company')}</th>
                <th>{view === 'all' ? t('invoices.periodHead') : t('invoicing.dueHead')}</th>
                {view === 'all' && <th className="num">{t('invoices.jobsHead')}</th>}
                <th>{t('common.status')}</th>
                <th className="num">{t('invoices.total')}</th>
                <th className="num">{t('invoicing.paidHead')}</th>
                <th className="num">{t('invoicing.openHead')}</th>
                <th aria-label="PDF" />
              </tr>
            </thead>
            <tbody>
              {list.map((inv) => (
                <tr key={inv.id}>
                  <td>
                    <button type="button" className="row-link" onClick={() => onOpen(inv.id)}>
                      {inv.number ?? t('invoices.draft')}
                    </button>
                  </td>
                  <td>
                    <button type="button" className="row-link" title={t('invoicing.filterCompany')} onClick={() => setCompanyId(inv.immoCompanyId)}>
                      {inv.companyName}
                    </button>
                  </td>
                  <td>{view === 'all' ? `${day(inv.periodStart)} – ${day(inv.periodEnd)}` : day(inv.dueDate)}</td>
                  {view === 'all' && <td className="num">{inv.jobCount}</td>}
                  <td>
                    <InvoiceStatusChip invoice={inv} />
                    {inv.status !== 'DRAFT' && inv.paidCents > 0 && inv.paidCents !== inv.totalCents && (
                      <>
                        {' '}
                        <Chip tone="off">{inv.paidCents > inv.totalCents ? t('invoicing.overpaid') : t('invoicing.partlyPaid')}</Chip>
                      </>
                    )}
                  </td>
                  <td className="num">{euros(inv.totalCents)}</td>
                  <td className="num">{inv.status === 'DRAFT' ? '' : euros(inv.paidCents)}</td>
                  <td className="num">{inv.status === 'DRAFT' ? '' : euros(inv.totalCents - inv.paidCents)}</td>
                  <td>
                    <PdfLink invoice={inv} />
                  </td>
                </tr>
              ))}
            </tbody>
            {issued.length > 0 && (
              <tfoot>
                <tr>
                  <th colSpan={view === 'all' ? 5 : 4}>{t('invoicing.totals', { n: issued.length })}</th>
                  <th className="num">{euros(issued.reduce((s, i) => s + i.totalCents, 0))}</th>
                  <th className="num">{euros(sum((i) => (i.status === 'DRAFT' ? 0 : i.paidCents)))}</th>
                  <th className="num">{euros(issued.reduce((s, i) => s + i.totalCents - i.paidCents, 0))}</th>
                  <th />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  );
}

export function PdfLink({ invoice }: { invoice: Pick<Invoice, 'id' | 'number'> }) {
  const { t } = useI18n();
  return (
    <a href={`/api/invoices/${invoice.id}/pdf`} target="_blank" rel="noreferrer" aria-label={t('invoicing.pdfOf', { n: invoice.number ?? t('invoices.draft') })}>
      PDF
    </a>
  );
}

// ---------------------------------------------------------------- late invoices

/**
 * Unpaid invoices past their due date, longest overdue first, with the reminders sent so far.
 * A reminder is proposed again when the last one is older than the reminder interval.
 */
export function LateView({ companies, intervalDays, onOpen }: { companies: Company[]; intervalDays: number; onOpen: (id: string) => void }) {
  const { t } = useI18n();
  const day = useDay();
  const queryClient = useQueryClient();
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [reminding, setReminding] = useState<Invoice[] | null>(null);
  const params = new URLSearchParams({ view: 'overdue' });
  if (companyId) params.set('immoCompanyId', companyId);
  const invoices = useQuery({ queryKey: ['invoices', 'list', params.toString()], queryFn: () => api.get<Invoice[]>(`/invoices?${params}`) });
  const now = today();
  const list = invoices.data ?? [];
  const due = (inv: Invoice) => !inv.lastReminderAt || addDays(inv.lastReminderAt.slice(0, 10), intervalDays) <= now;
  const toRemind = list.filter((i) => due(i) && i.billingEmail);

  return (
    <section>
      <div className="toolbar filters">
        <SelectInput label={t('pricing.company')} value={companyId} onChange={setCompanyId} empty={t('common.all')} options={companies.map((c) => ({ value: c.id, label: c.name }))} />
        <p className="toolbar-note muted">{t('invoicing.lateIntro', { n: intervalDays })}</p>
        {toRemind.length > 0 && (
          <Button variant="primary" onClick={() => setReminding(toRemind)}>
            {t('invoicing.remindAll', { n: toRemind.length })}
          </Button>
        )}
      </div>
      <ErrorMessage error={invoices.error} />
      {invoices.isPending ? (
        <Loading />
      ) : list.length === 0 ? (
        <Empty>{t('invoicing.noneLate')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('invoices.numberHead')}</th>
                <th>{t('pricing.company')}</th>
                <th>{t('invoicing.dueHead')}</th>
                <th className="num">{t('invoicing.daysLate')}</th>
                <th className="num">{t('invoicing.openHead')}</th>
                <th>{t('invoicing.remindersHead')}</th>
                <th aria-label={t('invoicing.sendReminder')} />
              </tr>
            </thead>
            <tbody>
              {list.map((inv) => (
                <tr key={inv.id}>
                  <td>
                    <button type="button" className="row-link" onClick={() => onOpen(inv.id)}>
                      {inv.number}
                    </button>
                  </td>
                  <td>
                    <button type="button" className="row-link" title={t('invoicing.filterCompany')} onClick={() => setCompanyId(inv.immoCompanyId)}>
                      {inv.companyName}
                    </button>
                  </td>
                  <td>{day(inv.dueDate)}</td>
                  <td className="num">{daysBetween(inv.dueDate!, now)}</td>
                  <td className="num">{euros(inv.totalCents - inv.paidCents)}</td>
                  <td>
                    {inv.reminderCount === 0 ? (
                      <span className="muted">{t('invoicing.noReminders')}</span>
                    ) : (
                      t('invoicing.remindersSent', { n: inv.reminderCount, date: day(inv.lastReminderAt) })
                    )}
                    {!inv.billingEmail && <span className="muted small-text"> · {t('invoicing.noBillingEmail')}</span>}
                  </td>
                  <td>
                    <Button className="small" variant={due(inv) ? 'primary' : 'secondary'} disabled={!inv.billingEmail} onClick={() => setReminding([inv])}>
                      {t('invoicing.sendReminder')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {reminding && (
        <ReminderDialog
          invoices={reminding}
          onClose={() => setReminding(null)}
          onSent={() => {
            setReminding(null);
            invalidateInvoicing(queryClient);
          }}
        />
      )}
    </section>
  );
}

/** Confirms sending reminders (one or several), with an optional note added to the mail. */
function ReminderDialog({ invoices, onClose, onSent }: { invoices: Invoice[]; onClose: () => void; onSent: () => void }) {
  const { t } = useI18n();
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(0);
  const send = useMutation({
    mutationFn: async () => {
      for (const inv of invoices) {
        await api.post(`/invoices/${inv.id}/reminders`, note.trim() ? { note: note.trim() } : {});
        setSent((n) => n + 1);
      }
    },
    onSuccess: onSent,
  });
  return (
    <Dialog title={t('invoicing.sendReminder')} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          send.mutate();
        }}
      >
        <p>{invoices.length === 1 ? t('invoicing.reminderTo', { n: invoices[0].number ?? '', to: invoices[0].billingEmail ?? '' }) : t('invoicing.remindersTo', { n: invoices.length })}</p>
        <TextInput label={t('invoicing.reminderNote')} value={note} onChange={setNote} maxLength={2000} hint={t('invoicing.reminderNoteHint')} />
        {send.isPending && invoices.length > 1 && <p className="muted">{t('invoicing.sending', { n: sent, total: invoices.length })}</p>}
        <ErrorMessage error={send.error} />
        <div className="actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={send.isPending}>
            {t('invoicing.send')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- payments

/** Bank statement import, and the payments the matcher couldn't place, to place by hand. */
export function PaymentsView({ onOpen }: { onOpen: (id: string) => void }) {
  const { t } = useI18n();
  const day = useDay();
  const queryClient = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const [match, setMatch] = useState<PaymentMatch | null>('UNMATCHED');
  const [assigning, setAssigning] = useState<Payment | null>(null);
  const payments = useQuery({ queryKey: ['payments', match], queryFn: () => api.get<Payment[]>(`/payments${match ? `?match=${match}` : ''}`) });
  const upload = useMutation({
    mutationFn: (f: File) => {
      const form = new FormData();
      form.append('file', f);
      return api.upload<PaymentImport>('/payments/import', form);
    },
    onSuccess: () => invalidateInvoicing(queryClient),
    onSettled: () => {
      if (file.current) file.current.value = '';
    },
  });
  const imports = useQuery({ queryKey: ['payments', 'imports'], queryFn: () => api.get<StatementImport[]>('/payments/imports') });
  const runInbox = useMutation({ mutationFn: () => api.post<{ files: unknown[] }>('/payments/inbox/run', {}), onSuccess: () => invalidateInvoicing(queryClient) });
  const ignore = useMutation({ mutationFn: (id: string) => api.patch(`/payments/${id}`, { ignore: true }), onSuccess: () => invalidateInvoicing(queryClient) });
  const matches: PaymentMatch[] = ['UNMATCHED', 'DEVIATING', 'MATCHED', 'IGNORED'];
  const r = upload.data;

  return (
    <section>
      <div className="card stack">
        <h2 className="card-title">{t('invoicing.importTitle')}</h2>
        <p className="muted">{t('invoicing.importIntro')}</p>
        <Field label={t('invoicing.importFile')}>
          <input ref={file} type="file" accept=".cod,.coda,.txt,text/plain" disabled={upload.isPending} onChange={(e) => e.target.files?.[0] && upload.mutate(e.target.files[0])} />
        </Field>
        {upload.isPending && <Loading />}
        <ErrorMessage error={upload.error} />
        {r && (
          <p className="alert alert-info" role="status">
            {t('invoicing.importResult', { found: r.found, matched: r.matched, deviating: r.deviating, unmatched: r.unmatched, duplicates: r.duplicates })}
          </p>
        )}
      </div>

      <div className="card stack">
        <div className="card-header">
          <h2 className="card-title">{t('invoicing.inboxTitle')}</h2>
          <Button className="small" busy={runInbox.isPending} onClick={() => runInbox.mutate()}>
            {t('invoicing.inboxRun')}
          </Button>
        </div>
        <p className="muted">{t('invoicing.inboxIntro')}</p>
        {runInbox.data && runInbox.data.files.length === 0 && <p role="status">{t('invoicing.inboxEmpty')}</p>}
        <ErrorMessage error={imports.error ?? runInbox.error} />
        {(imports.data ?? []).length > 0 && (
          <ul className="plain statement-imports">
            {imports.data!.slice(0, 10).map((i) => (
              <li key={i.id}>
                {day(i.importedAt)} · {i.filename} · {t(`invoicing.importSource.${i.source}`)} ·{' '}
                {i.error ? (
                  <span className="danger-text">{i.error}</span>
                ) : (
                  t('invoicing.importResult', { found: i.found, matched: i.matched, deviating: i.deviating, unmatched: i.unmatched, duplicates: i.duplicates })
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="toolbar filters">
        <SelectInput label={t('invoicing.matchFilter')} value={match} onChange={setMatch} empty={t('common.all')} options={matches.map((m) => ({ value: m, label: t(`payments.match.${m}`) }))} />
      </div>
      <ErrorMessage error={payments.error ?? ignore.error} />
      {payments.isPending ? (
        <Loading />
      ) : (payments.data ?? []).length === 0 ? (
        <Empty>{t('invoicing.noPayments')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('invoices.date')}</th>
                <th>{t('invoicing.payer')}</th>
                <th>{t('invoicing.communication')}</th>
                <th className="num">{t('invoices.amount')}</th>
                <th>{t('invoicing.invoiceHead')}</th>
                <th>{t('common.status')}</th>
                <th aria-label={t('invoicing.assign')} />
              </tr>
            </thead>
            <tbody>
              {payments.data!.map((p) => (
                <tr key={p.id}>
                  <td>{day(p.valueDate)}</td>
                  <td>
                    {p.counterpartyName ?? (p.source === 'MANUAL' ? t('payments.source.MANUAL') : '')}
                    {p.counterpartyAccount && <span className="muted small-text"> · {p.counterpartyAccount}</span>}
                  </td>
                  <td>{p.structuredReference ? structuredReference(p.structuredReference) : (p.communication ?? p.note ?? '')}</td>
                  <td className="num">{euros(p.amountCents)}</td>
                  <td>
                    {p.invoiceId && (
                      <button type="button" className="row-link" onClick={() => onOpen(p.invoiceId!)}>
                        {p.invoiceNumber} · {p.companyName}
                      </button>
                    )}
                  </td>
                  <td>
                    <Chip tone={p.match === 'MATCHED' ? 'on' : p.match === 'IGNORED' ? 'wait' : 'off'}>{t(`payments.match.${p.match}`)}</Chip>
                  </td>
                  <td className="row-actions">
                    <Button className="small" onClick={() => setAssigning(p)}>
                      {t('invoicing.assign')}
                    </Button>
                    {p.match === 'UNMATCHED' && (
                      <Button className="small" busy={ignore.isPending && ignore.variables === p.id} onClick={() => ignore.mutate(p.id)}>
                        {t('invoicing.ignore')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {assigning && (
        <AssignDialog
          payment={assigning}
          onClose={() => setAssigning(null)}
          onDone={() => {
            setAssigning(null);
            invalidateInvoicing(queryClient);
          }}
        />
      )}
    </section>
  );
}

/** Puts a payment on an open invoice (or takes it off). */
function AssignDialog({ payment, onClose, onDone }: { payment: Payment; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [invoiceId, setInvoiceId] = useState<string | null>(payment.invoiceId);
  const open = useQuery({ queryKey: ['invoices', 'list', 'view=unpaid'], queryFn: () => api.get<Invoice[]>('/invoices?view=unpaid') });
  const options = (open.data ?? []).map((i) => ({ value: i.id, label: `${i.number} · ${i.companyName} · ${euros(i.totalCents - i.paidCents)}` }));
  if (payment.invoiceId && !options.some((o) => o.value === payment.invoiceId)) options.unshift({ value: payment.invoiceId, label: `${payment.invoiceNumber} · ${payment.companyName}` });
  const save = useMutation({ mutationFn: () => api.patch(`/payments/${payment.id}`, { invoiceId }), onSuccess: onDone });
  return (
    <Dialog title={t('invoicing.assignTitle', { amount: euros(payment.amountCents) })} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {payment.communication && <p className="muted">{payment.communication}</p>}
        <SelectInput label={t('invoicing.invoiceHead')} value={invoiceId} onChange={setInvoiceId} empty={t('invoicing.noInvoice')} options={options} />
        <ErrorMessage error={open.error ?? save.error} />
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

// ---------------------------------------------------------------- one invoice

/**
 * One invoice: its lines and PDF; a draft can lose jobs, be deleted or issued; an issued one
 * shows its structured communication, payments and reminders, and takes a payment by hand.
 */
export function InvoiceDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useI18n();
  const day = useDay();
  const queryClient = useQueryClient();
  const invoice = useQuery({ queryKey: ['invoice', id], queryFn: () => api.get<InvoiceDetail>(`/invoices/${id}`) });
  const inv = invoice.data;
  const issued = inv?.status === 'ISSUED' || inv?.status === 'PAID';
  const payments = useQuery({ queryKey: ['payments', 'invoice', id], queryFn: () => api.get<Payment[]>(`/invoices/${id}/payments`), enabled: issued });
  const reminders = useQuery({ queryKey: ['invoice', id, 'reminders'], queryFn: () => api.get<InvoiceReminder[]>(`/invoices/${id}/reminders`), enabled: issued });
  const refresh = () => invalidateInvoicing(queryClient);
  const removeJob = useMutation({ mutationFn: (jobId: string) => api.delete(`/invoices/${id}/jobs/${jobId}`), onSuccess: refresh });
  const issue = useMutation({ mutationFn: () => api.post(`/invoices/${id}/issue`, {}), onSuccess: refresh });
  const paid = useMutation({ mutationFn: () => api.post(`/invoices/${id}/paid`, {}), onSuccess: refresh });
  const remove = useMutation({
    mutationFn: () => api.delete(`/invoices/${id}`),
    onSuccess: () => {
      refresh();
      onClose();
    },
  });
  const [confirmIssue, setConfirmIssue] = useState(false);
  const [paying, setPaying] = useState(false);
  const draft = inv?.status === 'DRAFT';

  return (
    <Dialog title={inv ? `${inv.number ?? t('invoices.draft')} · ${inv.companyName}` : t('common.loading')} open onClose={onClose}>
      <div className="stack wide-dialog">
        {inv && (
          <p className="meta">
            <InvoiceStatusChip invoice={inv} />
            <span className="muted">
              {t('invoices.period', { from: day(inv.periodStart), to: day(inv.periodEnd) })}
              {inv.issuedAt && ` · ${t('invoices.issuedOn', { date: day(inv.issuedAt) })}`}
              {inv.dueDate && ` · ${t('invoices.due', { date: day(inv.dueDate) })}`}
              {inv.paidAt && ` · ${t('invoices.paidOn', { date: day(inv.paidAt) })}`}
            </span>
            <PdfLink invoice={inv} />
          </p>
        )}
        {inv?.structuredReference && (
          <p>
            {t('invoicing.structured')}: <strong className="structured-ref">{structuredReference(inv.structuredReference)}</strong>
            {' · '}
            {t('invoicing.paidOf', { paid: euros(inv.paidCents), total: euros(inv.totalCents) })}
          </p>
        )}
        <InvoiceLines id={id} onRemoveJob={draft ? (jobId) => removeJob.mutate(jobId) : undefined} removing={removeJob.isPending ? removeJob.variables : null} />

        {issued && (payments.data ?? []).length > 0 && (
          <section aria-labelledby="inv-payments">
            <h3 id="inv-payments">{t('invoicing.payments')}</h3>
            <ul className="plain">
              {payments.data!.map((p) => (
                <li key={p.id}>
                  {day(p.valueDate)} · {euros(p.amountCents)} · {p.counterpartyName ?? t(`payments.source.${p.source}`)}
                  {(p.note ?? p.communication) && <span className="muted"> · {p.note ?? p.communication}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
        {issued && (reminders.data ?? []).length > 0 && (
          <section aria-labelledby="inv-reminders">
            <h3 id="inv-reminders">{t('invoicing.reminders')}</h3>
            <ul className="plain">
              {reminders.data!.map((r) => (
                <li key={r.id}>
                  {t('invoicing.reminderLine', { level: r.level, date: day(r.sentAt), to: r.sentTo, open: euros(r.openCents) })}
                  {r.sentByName && <span className="muted"> · {r.sentByName}</span>}
                  {r.note && <span className="muted"> · {r.note}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
        {paying && inv && (
          <PaymentForm
            invoice={inv}
            onDone={() => {
              setPaying(false);
              refresh();
            }}
            onCancel={() => setPaying(false)}
          />
        )}

        <ErrorMessage error={invoice.error ?? removeJob.error ?? issue.error ?? paid.error ?? remove.error} />
        {confirmIssue && <p className="alert alert-warning">{t('invoices.issueConfirm')}</p>}
        <div className="actions">
          <Button onClick={onClose}>{t('common.close')}</Button>
          {draft && (
            <>
              <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate()}>
                {t('invoices.deleteDraft')}
              </Button>
              <Button variant="primary" busy={issue.isPending} disabled={inv.jobCount === 0} onClick={() => (confirmIssue ? issue.mutate() : setConfirmIssue(true))}>
                {confirmIssue ? t('invoices.issueYes') : t('invoices.issue')}
              </Button>
            </>
          )}
          {inv?.status === 'ISSUED' && !paying && (
            <>
              <Button onClick={() => setPaying(true)}>{t('invoicing.registerPayment')}</Button>
              <Button variant="primary" busy={paid.isPending} onClick={() => paid.mutate()}>
                {t('invoices.markPaid')}
              </Button>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}

function PaymentForm({ invoice, onDone, onCancel }: { invoice: Invoice; onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  const [amount, setAmount] = useState<number | null>((invoice.totalCents - invoice.paidCents) / 100);
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const save = useMutation({
    mutationFn: () => api.post(`/invoices/${invoice.id}/payments`, { amountCents: Math.round((amount ?? 0) * 100), valueDate: date, ...(note.trim() ? { note: note.trim() } : {}) }),
    onSuccess: onDone,
  });
  return (
    <form
      className="stack card"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <h3>{t('invoicing.registerPayment')}</h3>
      <div className="row">
        <NumberInput label={t('invoices.amount')} value={amount} onChange={setAmount} required min={0.01} step={0.01} />
        <TextInput label={t('invoices.date')} type="date" value={date} onChange={setDate} required />
      </div>
      <TextInput label={t('invoicing.paymentNote')} value={note} onChange={setNote} maxLength={500} />
      <ErrorMessage error={save.error} />
      <div className="actions">
        <Button onClick={onCancel}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" busy={save.isPending}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}
