import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api/client';
import type { Item, JobDetail } from '../api/types';
import { useI18n } from '../i18n/i18n-context';
import { formatQuantity, loadDraft, planDraft, saveDraft, usedItems, usedQuantity, type UsedItem, type UsedLine } from './used-materials';
import { Button } from './ui';

const MAX = 10_000;

/**
 * The installer's checklist when finishing a job: each planned material, checked and filled in with
 * the plan, to adjust with −/+; what was brought back; and other materials to add from the catalog.
 * What they change is kept (sessionStorage) until they confirm. `children` come before the buttons
 * (a comment the move asks for, the error).
 */
export function UsedMaterialsForm({
  job,
  busy,
  onConfirm,
  onCancel,
  children,
}: {
  job: JobDetail;
  busy?: boolean;
  onConfirm: (items: UsedItem[]) => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const [lines, setLines] = useState<UsedLine[]>(() => loadDraft(job.id) ?? planDraft(job.items));
  useEffect(() => saveDraft(job.id, lines), [job.id, lines]);

  const update = (line: UsedLine, change: Partial<UsedLine>) =>
    setLines((all) => all.map((l) => (l.itemId === line.itemId && l.direction === line.direction ? { ...l, ...change } : l)));
  const add = (item: Item) =>
    setLines((all) =>
      all.some((l) => l.itemId === item.id && l.direction === 'OUT')
        ? all.map((l) => (l.itemId === item.id && l.direction === 'OUT' ? { ...l, checked: true } : l))
        : [...all, { itemId: item.id, sku: item.sku, name: item.name, direction: 'OUT', planned: 0, quantity: 1, checked: true }],
    );
  const remove = (line: UsedLine) => setLines((all) => all.filter((l) => !(l.itemId === line.itemId && l.direction === line.direction)));

  const out = lines.filter((l) => l.direction === 'OUT');
  const back = lines.filter((l) => l.direction === 'IN');
  const row = (l: UsedLine) => <UsedRow key={`${l.itemId}:${l.direction}`} line={l} onChange={(c) => update(l, c)} onRemove={l.planned === 0 ? () => remove(l) : undefined} />;

  return (
    <form
      className="stack used-materials"
      onSubmit={(e) => {
        e.preventDefault();
        onConfirm(usedItems(lines));
      }}
    >
      <p className="muted small-text">{t('used.intro')}</p>
      <section aria-label={t('used.out')}>
        <h3>{t('used.out')}</h3>
        <ul className="plain used-list">{out.map(row)}</ul>
      </section>
      {back.length > 0 && (
        <section aria-label={t('used.in')}>
          <h3>{t('used.in')}</h3>
          <ul className="plain used-list">{back.map(row)}</ul>
        </section>
      )}
      <AddMaterial immoCompanyId={job.immoCompanyId} onAdd={add} />
      {children}
      <div className="actions">
        <Button onClick={onCancel}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" className="big" busy={busy}>
          {t('used.confirm')}
        </Button>
      </div>
    </form>
  );
}

/** One material: the check, its name, what the plan said when it differs, and the quantity with big −/+. */
function UsedRow({ line, onChange, onRemove }: { line: UsedLine; onChange: (change: Partial<UsedLine>) => void; onRemove?: () => void }) {
  const { t } = useI18n();
  const used = usedQuantity(line);
  const deviates = used !== line.planned;
  const step = (delta: number) => {
    const quantity = Math.min(MAX, Math.max(0, line.quantity + delta));
    onChange({ quantity, checked: quantity > 0 });
  };
  return (
    <li className={deviates ? 'used-row deviates' : 'used-row'}>
      <label className="used-check">
        <input type="checkbox" checked={line.checked} onChange={(e) => onChange({ checked: e.target.checked, quantity: e.target.checked && line.quantity === 0 ? line.planned || 1 : line.quantity })} />
        <span>
          <strong>{line.name}</strong>
          {line.planned === 0 ? (
            <span className="muted small-text"> · {t('used.added')}</span>
          ) : (
            deviates && <span className="used-change"> {t('used.change', { planned: formatQuantity(line.planned), used: formatQuantity(used) })}</span>
          )}
        </span>
      </label>
      <span className="used-stepper">
        <button type="button" className="btn btn-secondary" aria-label={t('used.less', { name: line.name })} disabled={!line.checked || line.quantity <= 0} onClick={() => step(-1)}>
          −
        </button>
        <input
          type="number"
          inputMode="decimal"
          min={0}
          max={MAX}
          step="any"
          aria-label={t('used.quantity', { name: line.name })}
          disabled={!line.checked}
          value={line.checked ? line.quantity : 0}
          onChange={(e) => {
            const quantity = Math.min(MAX, Math.max(0, Number(e.target.value) || 0));
            onChange({ quantity });
          }}
        />
        <button type="button" className="btn btn-secondary" aria-label={t('used.more', { name: line.name })} onClick={() => (line.checked ? step(1) : onChange({ checked: true, quantity: Math.max(1, line.quantity) }))}>
          +
        </button>
        {onRemove && (
          <button type="button" className="btn btn-link" onClick={onRemove}>
            {t('common.remove')}
          </button>
        )}
      </span>
    </li>
  );
}

/** Search the catalog's active materials (generic ones and the job's company's) to add one. */
function AddMaterial({ immoCompanyId, onAdd }: { immoCompanyId?: string; onAdd: (item: Item) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const search = q.trim();
  const found = useQuery({
    queryKey: ['items', 'materials', search],
    queryFn: () => api.get<Item[]>('/items', { kind: 'MATERIAL', active: true, q: search }),
    enabled: open && search.length > 0,
    staleTime: 60_000,
  });
  const results = (found.data ?? []).filter((i) => i.immoCompanyId === null || i.immoCompanyId === immoCompanyId).slice(0, 8);
  if (!open) {
    return (
      <Button onClick={() => setOpen(true)} className="used-add">
        + {t('used.add')}
      </Button>
    );
  }
  return (
    <section aria-label={t('used.add')} className="used-search">
      <h3>{t('used.add')}</h3>
      <input type="search" autoFocus placeholder={t('used.search')} aria-label={t('used.search')} value={q} onChange={(e) => setQ(e.target.value)} />
      {search && found.isSuccess && results.length === 0 && <p className="muted small-text">{t('used.noResults')}</p>}
      {results.length > 0 && (
        <ul className="plain used-results">
          {results.map((i) => (
            <li key={i.id}>
              <button
                type="button"
                className="btn btn-link"
                onClick={() => {
                  onAdd(i);
                  setQ('');
                }}
              >
                + {i.name} <span className="muted small-text">{i.sku}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
