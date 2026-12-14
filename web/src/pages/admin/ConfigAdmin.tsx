import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { api, ApiError } from '../../api/client';
import type { ConfigListRow, FullConfig, Holiday, Labels, ListName, Role, Transition } from '../../api/types';
import { Checkbox, CheckboxGroup, LabelsInput, NumberInput, SelectInput, TextInput } from '../../components/form';
import { emptyLabels, useFormState } from '../../components/form-state';
import { Button, Card, Chip, Dialog, Empty, ErrorMessage, Field, Loading, StatusBadge } from '../../components/ui';
import { useI18n } from '../../i18n/i18n-context';
import type { MessageKey } from '../../i18n/messages';
import { TransferCard } from '../../components/TransferCard';

const useFullConfig = () => useQuery({ queryKey: ['config'], queryFn: () => api.get<FullConfig>('/config'), staleTime: 0 });

// ---------------------------------------------------------------- lists

type FieldDef =
  | { key: string; kind: 'bool' | 'color'; label: MessageKey; hint?: MessageKey }
  | { key: string; kind: 'int'; label: MessageKey; required?: boolean; nullable?: boolean; min?: number; hint?: MessageKey }
  | { key: string; kind: 'enum'; label: MessageKey; options: string[]; prefix: string; hint?: MessageKey };

const JOB_PHASES = ['REQUESTED', 'PLANNED', 'IN_PROGRESS', 'WORK_DONE', 'ACCEPTED', 'INVOICED', 'CANCELLED'];
const statusFields = (phases: string[], prefix: string): FieldDef[] => [
  { key: 'phase', kind: 'enum', label: 'lists.phase', options: phases, prefix, hint: 'lists.phaseHint' },
  { key: 'isDefaultForPhase', kind: 'bool', label: 'lists.defaultForPhase', hint: 'lists.defaultHint' },
  { key: 'color', kind: 'color', label: 'lists.color' },
];

/** The lists and their own fields (beyond code, label, order and active). */
const LISTS: { name: ListName; fields: FieldDef[] }[] = [
  { name: 'job-statuses', fields: statusFields(JOB_PHASES, 'phase.job.') },
  { name: 'job-types', fields: [
    { key: 'effect', kind: 'enum', label: 'lists.effect', options: ['INSTALL', 'SERVICE', 'STICKER', 'REMOVE'], prefix: 'effect.', hint: 'lists.effectHint' },
    { key: 'isDefaultForEffect', kind: 'bool', label: 'lists.defaultForEffect', hint: 'lists.defaultHint' },
    { key: 'customerRequestable', kind: 'bool', label: 'lists.customerRequestable' },
    { key: 'defaultMinutes', kind: 'int', label: 'lists.defaultMinutes', nullable: true, min: 1, hint: 'lists.defaultMinutesHint' },
  ] },
  { name: 'urgencies', fields: [
    { key: 'rank', kind: 'int', label: 'lists.rank', required: true, min: 0, hint: 'lists.rankHint' },
    { key: 'deadlineWorkingDays', kind: 'int', label: 'lists.deadlineDays', required: true, min: 0 },
    { key: 'surchargePercent', kind: 'int', label: 'lists.surcharge', min: -100 },
    { key: 'isDefault', kind: 'bool', label: 'lists.isDefault' },
  ] },
  { name: 'advertisement-types', fields: [{ key: 'stickerApplicable', kind: 'bool', label: 'lists.stickerApplicable' }] },
  { name: 'advertisement-states', fields: statusFields(['REQUESTED', 'ACTIVE', 'REMOVED', 'CANCELLED'], 'phase.ad.') },
  { name: 'project-statuses', fields: statusFields(['OPEN', 'SIGNED', 'CLOSING', 'CLOSED'], 'phase.project.') },
  { name: 'purposes', fields: [] },
  { name: 'real-estate-types', fields: [] },
  { name: 'ground-types', fields: [] },
  { name: 'item-categories', fields: [] },
];

export function ListsAdmin() {
  const { list = 'job-statuses' } = useParams();
  const navigate = useNavigate();
  const { t, label } = useI18n();
  const queryClient = useQueryClient();
  const config = useFullConfig();
  const [editing, setEditing] = useState<ConfigListRow | 'new' | null>(null);
  const def = LISTS.find((l) => l.name === list) ?? LISTS[0];
  const rows = [...(config.data?.lists[def.name] ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
  const remove = useMutation({
    mutationFn: (row: ConfigListRow) => api.delete(`/config/lists/${def.name}/${row.id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['config'] }),
  });
  const show = (f: FieldDef, row: ConfigListRow) => {
    const value = row[f.key];
    if (f.kind === 'bool') return value ? '✓' : '';
    if (f.kind === 'enum') return t(`${f.prefix}${value}` as MessageKey);
    if (f.kind === 'color') return value ? <span className="swatch" style={{ background: String(value) }} /> : '';
    return value === null || value === undefined ? '' : String(value);
  };

  return (
    <section>
      <div className="page-header">
        <h1>{t('admin.lists')}</h1>
        <Button variant="primary" onClick={() => setEditing('new')}>
          {t('common.add')}
        </Button>
      </div>
      <div className="toolbar filters">
        <SelectInput label={t('lists.list')} value={def.name} onChange={(v) => v && navigate(`/admin/lists/${v}`)} required options={LISTS.map((l) => ({ value: l.name, label: t(`list.${l.name}` as MessageKey) }))} />
        <p className="muted toolbar-note">{t(`list.${def.name}.about` as MessageKey)}</p>
      </div>
      <ErrorMessage error={config.error} />
      {remove.error instanceof ApiError && remove.error.status === 409 && remove.error.messages.some((m) => m.includes('in use')) ? <p className="alert alert-warning">{t('lists.inUse')}</p> : <ErrorMessage error={remove.error} />}
      {config.isPending ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty>{t('common.none')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('lists.label')}</th>
                <th>{t('lists.code')}</th>
                {def.fields.map((f) => (
                  <th key={f.key}>{t(f.label)}</th>
                ))}
                <th>{t('common.status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.active ? '' : 'inactive'}>
                  <td>
                    <button type="button" className="row-link" onClick={() => setEditing(r)}>
                      {def.fields.some((f) => f.kind === 'color') ? <StatusBadge row={r} /> : label(r.label)}
                    </button>
                  </td>
                  <td>
                    <code>{r.code}</code>
                  </td>
                  {def.fields.map((f) => (
                    <td key={f.key}>{show(f, r)}</td>
                  ))}
                  <td>{r.active ? <Chip tone="on">{t('common.active')}</Chip> : <Chip tone="off">{t('common.inactive')}</Chip>}</td>
                  <td className="num">
                    <Button variant="link" onClick={() => confirm(t('lists.confirmDelete', { name: label(r.label) })) && remove.mutate(r)}>
                      {t('common.remove')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <ListRowDialog
          list={def.name}
          fields={def.fields}
          row={editing === 'new' ? null : editing}
          nextOrder={(rows.at(-1)?.sortOrder ?? 0) + 10}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            queryClient.invalidateQueries({ queryKey: ['config'] });
          }}
        />
      )}
      <TransferCard section="lists" />
    </section>
  );
}

function ListRowDialog({ list, fields, row, nextOrder, onClose, onSaved }: { list: ListName; fields: FieldDef[]; row: ConfigListRow | null; nextOrder: number; onClose: () => void; onSaved: () => void }) {
  const { t, label } = useI18n();
  const [code, setCode] = useState(row?.code ?? '');
  const [labels, setLabels] = useState<Labels>(row?.label ?? emptyLabels());
  const [sortOrder, setSortOrder] = useState<number | null>(row?.sortOrder ?? nextOrder);
  const [active, setActive] = useState(row?.active ?? true);
  const [extra, setExtra] = useState<Record<string, unknown>>(() =>
    Object.fromEntries(fields.map((f) => [f.key, row ? row[f.key] : f.kind === 'bool' ? false : f.kind === 'enum' ? f.options[0] : null])),
  );
  const save = useMutation({
    mutationFn: () => {
      const body = { code, label: labels, sortOrder: sortOrder ?? 0, active, ...extra };
      return row ? api.patch(`/config/lists/${list}/${row.id}`, body) : api.post(`/config/lists/${list}`, body);
    },
    onSuccess: onSaved,
  });
  const setField = (key: string, value: unknown) => setExtra((e) => ({ ...e, [key]: value }));

  return (
    <Dialog title={row ? label(row.label) : t('common.add')} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <LabelsInput label={t('lists.label')} value={labels} onChange={setLabels} />
        <div className="row">
          <TextInput label={t('lists.code')} value={code} onChange={(v) => setCode(v.toUpperCase().replace(/[^A-Z0-9_]/g, '_'))} required pattern="[A-Z][A-Z0-9_]*" hint={t('lists.codeHint')} />
          <NumberInput label={t('lists.sortOrder')} value={sortOrder} onChange={setSortOrder} min={0} />
        </div>
        {fields.map((f) => {
          const value = extra[f.key];
          const hint = f.hint && t(f.hint);
          if (f.kind === 'bool') return <Checkbox key={f.key} label={t(f.label)} checked={!!value} onChange={(v) => setField(f.key, v)} hint={hint} />;
          if (f.kind === 'int') return <NumberInput key={f.key} label={t(f.label)} value={value as number | null} onChange={(v) => setField(f.key, v === null && !f.nullable ? undefined : v)} required={f.required} min={f.min} hint={hint} />;
          if (f.kind === 'enum') return <SelectInput key={f.key} label={t(f.label)} value={value as string} onChange={(v) => setField(f.key, v)} required options={f.options.map((o) => ({ value: o, label: t(`${f.prefix}${o}` as MessageKey) }))} hint={hint} />;
          return (
            <div key={f.key} className="row align-end">
              <Field label={t(f.label)}>
                <input type="color" className="color" value={(value as string) || '#64748b'} onChange={(e) => setField(f.key, e.target.value)} />
              </Field>
              {typeof value === 'string' && (
                <Button variant="link" onClick={() => setField(f.key, null)}>
                  {t('lists.noColor')}
                </Button>
              )}
            </div>
          );
        })}
        <Checkbox label={t('common.active')} checked={active} onChange={setActive} hint={t('lists.activeHint')} />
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

// ---------------------------------------------------------------- transitions

const ROLES: Role[] = ['IMMO_AGENT', 'IMMO_ADMIN', 'PLANNER', 'INSTALLER', 'ADMIN'];

export function TransitionsAdmin() {
  const { t, label } = useI18n();
  const queryClient = useQueryClient();
  const config = useFullConfig();
  const [editing, setEditing] = useState<Transition | 'new' | null>(null);
  const statuses = [...(config.data?.lists['job-statuses'] ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
  const status = (id: string) => statuses.find((s) => s.id === id);
  const order = (id: string) => status(id)?.sortOrder ?? 0;
  const rows = [...(config.data?.jobStatusTransitions ?? [])].sort((a, b) => order(a.fromStatusId) - order(b.fromStatusId) || order(a.toStatusId) - order(b.toStatusId));
  const remove = useMutation({
    mutationFn: (tr: Transition) => api.delete(`/config/job-status-transitions/${tr.id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['config'] }),
  });

  return (
    <section>
      <div className="page-header">
        <div>
          <h1>{t('admin.transitions')}</h1>
          <p className="muted">{t('transitions.about')}</p>
        </div>
        <Button variant="primary" onClick={() => setEditing('new')}>
          {t('common.add')}
        </Button>
      </div>
      <ErrorMessage error={config.error ?? remove.error} />
      {config.isPending ? (
        <Loading />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('transitions.from')}</th>
                <th>{t('transitions.to')}</th>
                <th>{t('transitions.who')}</th>
                <th>{t('transitions.requires')}</th>
                <th>{t('transitions.auto')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((tr) => (
                <tr key={tr.id}>
                  <td>
                    <StatusBadge row={status(tr.fromStatusId)} />
                  </td>
                  <td>
                    <button type="button" className="row-link" onClick={() => setEditing(tr)}>
                      <StatusBadge row={status(tr.toStatusId)} />
                    </button>
                  </td>
                  <td>{tr.allowedRoles.map((r) => t(`role.${r}` as MessageKey)).join(', ')}</td>
                  <td>{[tr.requiresPhoto && t('transitions.photo'), tr.requiresComment && t('transitions.comment')].filter(Boolean).join(', ')}</td>
                  <td>{tr.autoAfterWorkingDays !== null ? t('transitions.afterDays', { n: tr.autoAfterWorkingDays }) : ''}</td>
                  <td className="num">
                    <Button variant="link" onClick={() => confirm(t('transitions.confirmDelete', { from: label(status(tr.fromStatusId)?.label), to: label(status(tr.toStatusId)?.label) })) && remove.mutate(tr)}>
                      {t('common.remove')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <TransitionDialog
          transition={editing === 'new' ? null : editing}
          statuses={statuses.map((s) => ({ value: s.id, label: label(s.label) }))}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            queryClient.invalidateQueries({ queryKey: ['config'] });
          }}
        />
      )}
      <TransferCard section="transitions" />
    </section>
  );
}

function TransitionDialog({ transition, statuses, onClose, onSaved }: { transition: Transition | null; statuses: { value: string; label: string }[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const { values: v, set } = useFormState({
    fromStatusId: transition?.fromStatusId ?? null,
    toStatusId: transition?.toStatusId ?? null,
    allowedRoles: transition?.allowedRoles ?? (['PLANNER', 'ADMIN'] as Role[]),
    requiresPhoto: transition?.requiresPhoto ?? false,
    requiresComment: transition?.requiresComment ?? false,
    autoAfterWorkingDays: transition?.autoAfterWorkingDays ?? null,
  });
  const save = useMutation({
    mutationFn: () => {
      const rules = { allowedRoles: v.allowedRoles, requiresPhoto: v.requiresPhoto, requiresComment: v.requiresComment, autoAfterWorkingDays: v.autoAfterWorkingDays };
      return transition
        ? api.patch(`/config/job-status-transitions/${transition.id}`, rules)
        : api.post('/config/job-status-transitions', { fromStatusId: v.fromStatusId, toStatusId: v.toStatusId, ...rules });
    },
    onSuccess: onSaved,
  });
  return (
    <Dialog title={t('admin.transitions')} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="row">
          <SelectInput label={t('transitions.from')} value={v.fromStatusId} onChange={(x) => set('fromStatusId', x)} options={statuses} required />
          <SelectInput label={t('transitions.to')} value={v.toStatusId} onChange={(x) => set('toStatusId', x)} options={statuses} required />
        </div>
        {transition && <p className="field-hint">{t('transitions.fixedEnds')}</p>}
        <CheckboxGroup label={t('transitions.who')} values={v.allowedRoles} onChange={(x) => set('allowedRoles', x)} options={ROLES.map((r) => ({ value: r, label: t(`role.${r}` as MessageKey) }))} />
        <Checkbox label={t('transitions.requiresPhoto')} checked={v.requiresPhoto} onChange={(x) => set('requiresPhoto', x)} />
        <Checkbox label={t('transitions.requiresComment')} checked={v.requiresComment} onChange={(x) => set('requiresComment', x)} />
        <NumberInput label={t('transitions.autoDays')} value={v.autoAfterWorkingDays} onChange={(x) => set('autoAfterWorkingDays', x)} min={0} hint={t('transitions.autoHint')} />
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

// ---------------------------------------------------------------- holidays

export function HolidaysAdmin() {
  const { t, label, date } = useI18n();
  const queryClient = useQueryClient();
  const config = useFullConfig();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [adding, setAdding] = useState(false);
  const rows = (config.data?.publicHolidays ?? []).filter((h) => h.date.startsWith(String(year)));
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['config'] });
  const remove = useMutation({ mutationFn: (h: Holiday) => api.delete(`/config/public-holidays/${h.date}`), onSuccess: refresh });

  return (
    <section>
      <div className="page-header">
        <div>
          <h1>{t('admin.holidays')}</h1>
          <p className="muted">{t('holidays.about')}</p>
        </div>
        <Button variant="primary" onClick={() => setAdding(true)}>
          {t('common.add')}
        </Button>
      </div>
      <div className="toolbar">
        <div className="date-nav">
          <Button variant="ghost" onClick={() => setYear(year - 1)}>‹</Button>
          <strong className="date-nav-label">{year}</strong>
          <Button variant="ghost" onClick={() => setYear(year + 1)}>›</Button>
        </div>
      </div>
      <ErrorMessage error={config.error ?? remove.error} />
      {rows.length === 0 ? (
        <Empty>{t('holidays.none')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <tbody>
              {rows.map((h) => (
                <tr key={h.date}>
                  <td>{date(h.date, { weekday: 'long', day: 'numeric', month: 'long' })}</td>
                  <td>{label(h.label)}</td>
                  <td className="num">
                    <Button variant="link" onClick={() => remove.mutate(h)}>
                      {t('common.remove')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding && <HolidayDialog onClose={() => setAdding(false)} onSaved={() => (setAdding(false), refresh())} />}
      <TransferCard section="holidays" />
    </section>
  );
}

function HolidayDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [day, setDay] = useState('');
  const [labels, setLabels] = useState<Labels>(emptyLabels());
  const save = useMutation({ mutationFn: () => api.put(`/config/public-holidays/${day}`, { label: labels }), onSuccess: onSaved });
  return (
    <Dialog title={t('admin.holidays')} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <TextInput label={t('holidays.date')} type="date" value={day} onChange={setDay} required />
        <LabelsInput label={t('holidays.name')} value={labels} onChange={setLabels} />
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

// ---------------------------------------------------------------- settings

type SettingEditor = 'timeZone' | 'weekdays' | 'int' | 'number' | 'clock' | 'period' | 'text' | 'lines';
const SETTINGS: { key: string; editor: SettingEditor; unit?: MessageKey }[] = [
  { key: 'timeZone', editor: 'timeZone' },
  { key: 'workingWeekdays', editor: 'weekdays' },
  { key: 'defaultWorkdayStart', editor: 'clock' },
  { key: 'defaultWorkdayEnd', editor: 'clock' },
  { key: 'defaultJobMinutes', editor: 'int', unit: 'unit.minutes' },
  { key: 'warehouseStopMinutes', editor: 'int', unit: 'unit.minutes' },
  { key: 'planningTimeLimitSeconds', editor: 'int', unit: 'unit.seconds' },
  { key: 'planningLateDayCostMinutes', editor: 'int', unit: 'unit.minutes' },
  { key: 'planningUnplannedCostMinutes', editor: 'int', unit: 'unit.minutes' },
  { key: 'pushBundleSeconds', editor: 'int', unit: 'unit.seconds' },
  { key: 'vatPercent', editor: 'number', unit: 'unit.percent' },
  { key: 'invoicePeriod', editor: 'period' },
  { key: 'invoiceDueDays', editor: 'int', unit: 'unit.days' },
  { key: 'reminderIntervalDays', editor: 'int', unit: 'unit.days' },
  { key: 'invoiceIssuerName', editor: 'text' },
  { key: 'invoiceIssuerAddress', editor: 'lines' },
  { key: 'invoiceIssuerVatNumber', editor: 'text' },
  { key: 'invoiceIssuerIban', editor: 'text' },
  { key: 'invoiceIssuerBic', editor: 'text' },
  { key: 'invoiceIssuerEmail', editor: 'text' },
];

export function SettingsAdmin() {
  const { t } = useI18n();
  const config = useFullConfig();
  if (config.isPending) return <Loading />;
  return (
    <section className="readable">
      <div className="page-header">
        <h1>{t('admin.settings')}</h1>
      </div>
      <ErrorMessage error={config.error} />
      <Card className="settings">
        {SETTINGS.map((s) => (
          <SettingRow key={s.key} setting={s} value={config.data?.settings[s.key]} />
        ))}
      </Card>
      <TransferCard section="settings" />
    </section>
  );
}

function SettingRow({ setting, value }: { setting: (typeof SETTINGS)[number]; value: unknown }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<unknown>(value);
  const save = useMutation({
    mutationFn: () => api.put(`/config/settings/${setting.key}`, { value: draft }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['config'] }),
  });
  const changed = JSON.stringify(draft) !== JSON.stringify(value);
  const name = t(`setting.${setting.key}` as MessageKey);
  const unit = setting.unit && t(setting.unit);
  let editor;
  switch (setting.editor) {
    case 'timeZone':
      editor = (
        <select value={String(draft)} onChange={(e) => setDraft(e.target.value)} aria-label={name}>
          {Intl.supportedValuesOf('timeZone').map((z) => (
            <option key={z}>{z}</option>
          ))}
        </select>
      );
      break;
    case 'weekdays':
      editor = (
        <div className="checkbox-options">
          {[1, 2, 3, 4, 5, 6, 7].map((d) => (
            <label key={d}>
              <input
                type="checkbox"
                checked={(draft as number[]).includes(d)}
                onChange={(e) => setDraft(e.target.checked ? [...(draft as number[]), d].sort() : (draft as number[]).filter((x) => x !== d))}
              />
              <span>{t(`weekday.${d}` as MessageKey)}</span>
            </label>
          ))}
        </div>
      );
      break;
    case 'clock':
      editor = <input type="time" value={String(draft)} onChange={(e) => setDraft(e.target.value)} aria-label={name} className="narrow" />;
      break;
    case 'period':
      editor = (
        <select value={String(draft)} onChange={(e) => setDraft(e.target.value)} aria-label={name}>
          {['WEEK', 'MONTH', 'QUARTER'].map((p) => (
            <option key={p} value={p}>
              {t(`period.${p}` as MessageKey)}
            </option>
          ))}
        </select>
      );
      break;
    case 'text':
      editor = <input type="text" value={String(draft ?? '')} onChange={(e) => setDraft(e.target.value)} aria-label={name} />;
      break;
    case 'lines':
      editor = <textarea rows={3} value={String(draft ?? '')} onChange={(e) => setDraft(e.target.value)} aria-label={name} />;
      break;
    default:
      editor = (
        <input
          type="number"
          step={setting.editor === 'int' ? 1 : 'any'}
          value={String(draft)}
          onChange={(e) => setDraft(e.target.value === '' ? '' : Number(e.target.value))}
          aria-label={name}
          className="narrow"
        />
      );
  }
  return (
    <form
      className="setting"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div>
        <strong>{name}</strong>
        <p className="field-hint">{t(`setting.${setting.key}.about` as MessageKey)}</p>
      </div>
      <div className="setting-editor">
        {editor} {unit && <span className="muted">{unit}</span>}
        <Button type="submit" variant="primary" className="small" disabled={!changed} busy={save.isPending}>
          {t('common.save')}
        </Button>
      </div>
      <ErrorMessage error={save.error} />
    </form>
  );
}
