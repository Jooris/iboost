import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, ApiError } from '../../api/client';
import { useConfig } from '../../api/config';
import type { Billboard, BillboardRow, Company, StockLevel, StockLocation } from '../../api/types';
import { BillboardPicture } from '../../components/Billboard';
import { BILLBOARD_SIZES, sizeText } from '../../components/billboard-size';
import { Checkbox, NumberInput, SelectInput, TextInput } from '../../components/form';
import { useFormState, useLabelled } from '../../components/form-state';
import { MultiSelectFilter } from '../../components/MultiSelectFilter';
import { TransferCard } from '../../components/TransferCard';
import { Button, Dialog, Empty, ErrorMessage, Field, Inactive, Loading } from '../../components/ui';
import { useI18n } from '../../i18n/i18n-context';

type State = 'active' | 'inactive' | 'all';

/**
 * The billboards of every customer: by default only the active ones, filtered by customer, type,
 * purpose and type of property. Create, edit, stock, and delete (only when no job uses it; a billboard
 * in use can only be made inactive).
 */
export function BillboardsAdmin() {
  const { t, label } = useI18n();
  const config = useConfig();
  const labelled = useLabelled();
  const queryClient = useQueryClient();
  const [q, setQ] = useState('');
  const [companyIds, setCompanyIds] = useState<string[] | null>(null);
  const [typeId, setTypeId] = useState<string | null>(null);
  const [purposeId, setPurposeId] = useState<string | null>(null);
  const [realEstateTypeId, setRealEstateTypeId] = useState<string | null>(null);
  const [state, setState] = useState<State>('active');
  const [editing, setEditing] = useState<BillboardRow | 'new' | null>(null);
  const [stockOf, setStockOf] = useState<BillboardRow | null>(null);
  const [deleting, setDeleting] = useState<BillboardRow | null>(null);
  const companies = useQuery({ queryKey: ['companies'], queryFn: () => api.get<Company[]>('/immo-companies') });

  const query = {
    state,
    q: q.trim() || undefined,
    immoCompanyIds: companyIds === null ? undefined : companyIds.join(','),
    advertisementTypeId: typeId,
    purposeId,
    realEstateTypeId,
  };
  // No customer ticked: nothing to show, without asking.
  const billboards = useQuery({
    queryKey: ['billboards', 'admin', query],
    queryFn: () => api.get<BillboardRow[]>('/billboards', query),
    enabled: companyIds === null || companyIds.length > 0,
  });
  const rows = companyIds?.length === 0 ? [] : (billboards.data ?? []);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['billboards'] });
  const companyOptions = (companies.data ?? []).map((c) => ({ id: c.id, name: c.name }));
  const picked = companyIds === null ? null : new Set(companyIds);
  const generic = t('billboards.generic');

  const disable = useMutation({ mutationFn: (b: Billboard) => api.patch(`/billboards/${b.id}`, { active: false }), onSuccess: refresh });

  return (
    <section>
      <div className="page-header">
        <div>
          <h1>{t('admin.billboards')}</h1>
          <p className="muted">{t('billboards.about')}</p>
        </div>
        <Button variant="primary" onClick={() => setEditing('new')}>
          {t('billboards.create')}
        </Button>
      </div>
      <div className="toolbar filters">
        <TextInput label={t('common.search')} value={q} onChange={setQ} type="search" />
        <MultiSelectFilter
          icon="🏢"
          label={t('billboards.customers')}
          summary={picked === null ? t('projects.companies.all') : t('projects.companies.some', { n: picked.size })}
          options={companyOptions}
          checked={(id) => picked === null || picked.has(id)}
          onToggle={(id) => {
            const next = new Set(picked ?? companyOptions.map((o) => o.id));
            if (next.has(id)) next.delete(id);
            else next.add(id);
            setCompanyIds(companyOptions.every((o) => next.has(o.id)) ? null : [...next]);
          }}
          onAll={() => setCompanyIds(null)}
          onNone={() => setCompanyIds([])}
        />
        <SelectInput label={t('billboards.type')} value={typeId} onChange={setTypeId} empty={t('common.all')} options={labelled(config.list('advertisement-types'))} />
        <SelectInput label={t('items.purpose')} value={purposeId} onChange={setPurposeId} empty={t('common.all')} options={labelled(config.list('purposes'))} />
        <SelectInput label={t('billboards.realEstateType')} value={realEstateTypeId} onChange={setRealEstateTypeId} empty={t('common.all')} options={labelled(config.list('real-estate-types'))} />
        <SelectInput<State>
          label={t('common.status')}
          value={state}
          onChange={(v) => setState(v ?? 'active')}
          required
          options={[
            { value: 'active', label: t('billboards.state.active') },
            { value: 'inactive', label: t('billboards.state.inactive') },
            { value: 'all', label: t('billboards.state.all') },
          ]}
        />
      </div>
      <ErrorMessage error={billboards.error ?? disable.error} />
      {billboards.isLoading ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty>{t('billboards.none')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table billboards-table">
            <thead>
              <tr>
                <th aria-label={t('billboards.picture')} />
                <th>{t('billboards.name')}</th>
                <th>{t('billboards.customer')}</th>
                <th>{t('billboards.type')}</th>
                <th>{t('items.purpose')}</th>
                <th>{t('billboards.realEstateType')}</th>
                <th>{t('billboards.size')}</th>
                <th className="num" title={t('billboards.stockHint')}>
                  {t('billboards.stock')}
                </th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id} className={b.active ? '' : 'inactive'}>
                  <td>
                    <BillboardPicture billboard={b} />
                  </td>
                  <td>
                    <button type="button" className="row-link" onClick={() => setEditing(b)}>
                      {b.name}
                    </button>
                    {!b.active && <Inactive />}
                    <div className="muted small">
                      <code>{b.sku}</code>
                    </div>
                  </td>
                  <td>{b.immoCompanyName}</td>
                  <td>{b.advertisementTypeId ? label(config.row('advertisement-types', b.advertisementTypeId)?.label) : generic}</td>
                  <td>{b.purposeId ? label(config.row('purposes', b.purposeId)?.label) : generic}</td>
                  <td>{b.realEstateTypeId ? label(config.row('real-estate-types', b.realEstateTypeId)?.label) : generic}</td>
                  <td>{sizeText(b)}</td>
                  <td className="num">
                    <button type="button" className="row-link" onClick={() => setStockOf(b)} title={t('billboards.stockHint')}>
                      {t('billboards.stockCell', { warehouse: b.stock.warehouse, vans: b.stock.vans, sites: b.stock.sites })}
                    </button>
                  </td>
                  <td className="actions">
                    <Button className="small" onClick={() => setStockOf(b)}>
                      {t('billboards.stockManage')}
                    </Button>
                    {b.jobCount === 0 ? (
                      <Button className="small" variant="danger" onClick={() => setDeleting(b)}>
                        {t('common.remove')}
                      </Button>
                    ) : (
                      b.active && (
                        <Button className="small" title={t('billboards.inUse', { n: b.jobCount })} disabled={disable.isPending} onClick={() => disable.mutate(b)}>
                          {t('billboards.disable')}
                        </Button>
                      )
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <BillboardDialog
          billboard={editing === 'new' ? null : editing}
          companies={companies.data ?? []}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      {stockOf && <StockDialog billboard={stockOf} onClose={() => setStockOf(null)} onChanged={refresh} />}
      {deleting && (
        <DeleteDialog
          billboard={deleting}
          onClose={() => setDeleting(null)}
          onDone={() => {
            setDeleting(null);
            refresh();
          }}
        />
      )}
      <TransferCard section="billboards" />
    </section>
  );
}

const sizeKey = (w: number | null, h: number | null) => (w && h && BILLBOARD_SIZES.some(([a, b]) => a === w && b === h) ? `${w}x${h}` : 'custom');

/** Create (with its picture, which is asked for) or edit a billboard. */
function BillboardDialog({ billboard, companies, onClose, onSaved }: { billboard: Billboard | null; companies: Company[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const config = useConfig();
  const labelled = useLabelled();
  const { values: v, set } = useFormState({
    sku: billboard?.sku ?? '',
    name: billboard?.name ?? '',
    immoCompanyId: billboard?.immoCompanyId ?? null,
    advertisementTypeId: billboard?.advertisementTypeId ?? null,
    purposeId: billboard?.purposeId ?? null,
    realEstateTypeId: billboard?.realEstateTypeId ?? null,
    widthCm: billboard?.widthCm ?? BILLBOARD_SIZES[3][0],
    heightCm: billboard?.heightCm ?? BILLBOARD_SIZES[3][1],
    volumeLiters: billboard?.volumeLiters ?? 0,
    weightKg: billboard?.weightKg ?? 0,
    active: billboard?.active ?? true,
  });
  const [size, setSize] = useState(() => sizeKey(v.widthCm, v.heightCm));
  const [picture, setPicture] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const choose = (file: File | null) => {
    if (preview) URL.revokeObjectURL(preview);
    setPicture(file);
    setPreview(file ? URL.createObjectURL(file) : null);
  };

  const save = useMutation({
    mutationFn: async () => {
      const saved = billboard ? await api.patch<Billboard>(`/billboards/${billboard.id}`, v) : await api.post<Billboard>('/billboards', v);
      if (picture) {
        const form = new FormData();
        form.append('picture', picture);
        await api.upload(`/billboards/${saved.id}/picture`, form);
      }
      return saved;
    },
    onSuccess: onSaved,
  });

  return (
    <Dialog title={billboard?.name ?? t('billboards.create')} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="row">
          <TextInput label={t('items.sku')} value={v.sku} onChange={(x) => set('sku', x)} required maxLength={60} />
          <TextInput label={t('billboards.name')} value={v.name} onChange={(x) => set('name', x)} required maxLength={200} />
        </div>
        <SelectInput label={t('billboards.customer')} value={v.immoCompanyId} onChange={(x) => set('immoCompanyId', x)} required empty="" options={companies.map((c) => ({ value: c.id, label: c.name }))} />
        <div className="row">
          <SelectInput label={t('billboards.type')} value={v.advertisementTypeId} onChange={(x) => set('advertisementTypeId', x)} empty={t('billboards.generic')} options={labelled(config.list('advertisement-types'))} />
          <SelectInput label={t('items.purpose')} value={v.purposeId} onChange={(x) => set('purposeId', x)} empty={t('billboards.generic')} options={labelled(config.list('purposes'))} />
          <SelectInput label={t('billboards.realEstateType')} value={v.realEstateTypeId} onChange={(x) => set('realEstateTypeId', x)} empty={t('billboards.generic')} options={labelled(config.list('real-estate-types'))} />
        </div>
        <div className="row">
          <Field label={t('billboards.size')}>
            <select
              value={size}
              onChange={(e) => {
                setSize(e.target.value);
                const preset = BILLBOARD_SIZES.find(([w, h]) => `${w}x${h}` === e.target.value);
                if (preset) {
                  set('widthCm', preset[0]);
                  set('heightCm', preset[1]);
                }
              }}
            >
              {BILLBOARD_SIZES.map(([w, h]) => (
                <option key={`${w}x${h}`} value={`${w}x${h}`}>
                  {w} × {h} cm
                </option>
              ))}
              <option value="custom">{t('billboards.customSize')}</option>
            </select>
          </Field>
          {size === 'custom' && (
            <>
              <NumberInput label={t('items.width')} value={v.widthCm} onChange={(x) => set('widthCm', x ?? 0)} min={1} required />
              <NumberInput label={t('items.height')} value={v.heightCm} onChange={(x) => set('heightCm', x ?? 0)} min={1} required />
            </>
          )}
        </div>
        <div className="row">
          <NumberInput label={t('items.volume')} value={v.volumeLiters} onChange={(x) => set('volumeLiters', x ?? 0)} min={0} step="any" hint={t('items.volumeHint')} />
          <NumberInput label={t('items.weight')} value={v.weightKg} onChange={(x) => set('weightKg', x ?? 0)} min={0} step="any" />
        </div>
        <Field label={t('billboards.picture')} hint={billboard ? t('billboards.pictureReplace') : t('billboards.pictureRequired')}>
          <input type="file" accept="image/*" onChange={(e) => choose(e.target.files?.[0] ?? null)} />
        </Field>
        {(preview || billboard?.pictureUrl) && <BillboardPicture billboard={{ name: v.name, pictureUrl: preview ?? billboard!.pictureUrl }} size="large" />}
        <Checkbox label={t('common.active')} checked={v.active} onChange={(x) => set('active', x)} />
        <ErrorMessage error={save.error} />
        <div className="actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          {/* A new billboard needs its picture. */}
          <Button type="submit" variant="primary" busy={save.isPending} disabled={!picture && !billboard?.pictureUrl}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Delete a billboard no job uses; if the API says it is in use after all, offer to make it inactive. */
function DeleteDialog({ billboard, onClose, onDone }: { billboard: Billboard; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const remove = useMutation({ mutationFn: () => api.delete(`/billboards/${billboard.id}`), onSuccess: onDone });
  const disable = useMutation({ mutationFn: () => api.patch(`/billboards/${billboard.id}`, { active: false }), onSuccess: onDone });
  const inUse = remove.error instanceof ApiError && remove.error.status === 409;
  return (
    <Dialog title={t('billboards.deleteTitle', { name: billboard.name })} open onClose={onClose}>
      <div className="stack">
        <p>{inUse ? t('billboards.deleteInUse') : t('billboards.deleteAsk')}</p>
        <ErrorMessage error={inUse ? disable.error : remove.error} />
        <div className="actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          {inUse ? (
            billboard.active && (
              <Button variant="primary" busy={disable.isPending} onClick={() => disable.mutate()}>
                {t('billboards.disable')}
              </Button>
            )
          ) : (
            <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate()}>
              {t('common.remove')}
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}

/**
 * The billboard's stock per warehouse, van and site, and changing it: new boards into a warehouse,
 * a move between places (or out, when broken or lost), or a count.
 */
function StockDialog({ billboard, onClose, onChanged }: { billboard: Billboard; onClose: () => void; onChanged: () => void }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const locations = useQuery({ queryKey: ['stock', 'locations'], queryFn: () => api.get<StockLocation[]>('/stock/locations') });
  const levels = useQuery({ queryKey: ['stock', 'levels', 'item', billboard.id], queryFn: () => api.get<StockLevel[]>('/stock/levels', { itemId: billboard.id }) });
  const own = (locations.data ?? []).filter((l) => l.type !== 'SITE');
  const name = (l: StockLocation | undefined) =>
    !l ? '?' : l.type === 'WAREHOUSE' ? (l.warehouseName ?? '') : l.type === 'VAN' ? t('stock.van', { plate: l.vanPlate ?? '' }) : t('stock.site', { address: l.projectAddress ?? '' });
  const where = (id: string) => name(locations.data?.find((l) => l.id === id));

  const [action, setAction] = useState<'add' | 'move' | 'count'>('add');
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [quantity, setQuantity] = useState<number | null>(1);
  const [reason, setReason] = useState('');
  const options = own.map((l) => ({ value: l.id, label: name(l) }));
  const done = () => {
    queryClient.invalidateQueries({ queryKey: ['stock'] });
    onChanged();
    setQuantity(1);
    setReason('');
  };
  const save = useMutation({
    mutationFn: () => {
      if (action === 'count') return api.post('/stock/counts', { locationId: to, itemId: billboard.id, countedQuantity: quantity ?? 0, ...(reason.trim() && { reason: reason.trim() }) });
      return api.post('/stock/movements', {
        itemId: billboard.id,
        quantity,
        fromLocationId: action === 'add' ? null : from,
        toLocationId: to,
        reason: reason.trim() || (action === 'add' ? t('billboards.stock.addReason') : t('billboards.stock.moveReason')),
      });
    },
    onSuccess: done,
  });

  return (
    <Dialog title={t('billboards.stockOf', { name: billboard.name })} open onClose={onClose}>
      <div className="stack">
        <ErrorMessage error={locations.error ?? levels.error} />
        {levels.isPending ? (
          <Loading />
        ) : (levels.data ?? []).length === 0 ? (
          <Empty>{t('billboards.stock.empty')}</Empty>
        ) : (
          <table className="table">
            <tbody>
              {(levels.data ?? []).map((l) => (
                <tr key={l.locationId}>
                  <td>{where(l.locationId)}</td>
                  <td className={`num${l.quantity < 0 ? ' negative' : ''}`}>{l.quantity}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <SelectInput<'add' | 'move' | 'count'>
            label={t('billboards.stock.action')}
            value={action}
            onChange={(x) => setAction(x ?? 'add')}
            required
            options={[
              { value: 'add', label: t('billboards.stock.add') },
              { value: 'move', label: t('billboards.stock.move') },
              { value: 'count', label: t('billboards.stock.count') },
            ]}
          />
          <div className="row">
            {action === 'move' && <SelectInput label={t('stock.from')} value={from} onChange={setFrom} required empty="" options={options} />}
            {action === 'move' ? (
              <SelectInput label={t('stock.to')} value={to} onChange={setTo} empty={t('stock.outside')} options={options} />
            ) : (
              <SelectInput label={action === 'count' ? t('stock.location') : t('stock.to')} value={to} onChange={setTo} required empty="" options={options} />
            )}
            <NumberInput label={action === 'count' ? t('billboards.stock.counted') : t('stock.quantity')} value={quantity} onChange={setQuantity} min={action === 'count' ? 0 : 1} required />
          </div>
          <TextInput label={t('stock.reason')} value={reason} onChange={setReason} maxLength={500} />
          <ErrorMessage error={save.error} />
          <div className="actions">
            <Button onClick={onClose}>{t('common.close')}</Button>
            <Button type="submit" variant="primary" busy={save.isPending}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </div>
    </Dialog>
  );
}
