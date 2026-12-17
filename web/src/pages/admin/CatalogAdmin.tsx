import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api/client';
import { useConfig } from '../../api/config';
import type { CatalogItem, Company, Labels, Locale, MethodDetail } from '../../api/types';
import { Checkbox, CheckboxGroup, LabelsInput, NumberInput, SelectInput, TextInput } from '../../components/form';
import { emptyLabels, useFormState, useLabelled } from '../../components/form-state';
import { Button, Dialog, Empty, ErrorMessage, Field, Inactive, Loading } from '../../components/ui';
import { euros } from '../../format';
import { useI18n } from '../../i18n/i18n-context';
import { TransferCard } from '../../components/TransferCard';


// ---------------------------------------------------------------- items

export function ItemsAdmin() {
  const { t, label } = useI18n();
  const config = useConfig();
  const queryClient = useQueryClient();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'MATERIAL' | 'TOOL' | null>(null);
  const [owner, setOwner] = useState<string | null>(null);
  const [editing, setEditing] = useState<CatalogItem | 'new' | null>(null);
  const companies = useQuery({ queryKey: ['companies'], queryFn: () => api.get<Company[]>('/immo-companies') });
  // Billboards have their own screen.
  const params = new URLSearchParams({ billboard: 'false' });
  if (q.trim()) params.set('q', q.trim());
  if (kind) params.set('kind', kind);
  if (owner) params.set('immoCompanyId', owner);
  const items = useQuery({ queryKey: ['items', 'admin', params.toString()], queryFn: () => api.get<CatalogItem[]>(`/items?${params}`) });
  const company = (id: string | null) => companies.data?.find((c) => c.id === id)?.name;

  return (
    <section>
      <div className="page-header">
        <h1>{t('admin.items')}</h1>
        <Button variant="primary" onClick={() => setEditing('new')}>
          {t('common.add')}
        </Button>
      </div>
      <div className="toolbar filters">
        <TextInput label={t('common.search')} value={q} onChange={setQ} type="search" />
        <SelectInput label={t('items.kind')} value={kind} onChange={setKind} empty={t('common.all')} options={[{ value: 'MATERIAL' as const, label: t('items.MATERIAL') }, { value: 'TOOL' as const, label: t('items.TOOL') }]} />
        <SelectInput
          label={t('items.owner')}
          value={owner}
          onChange={setOwner}
          empty={t('common.all')}
          options={[{ value: 'generic', label: t('items.generic') }, ...(companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))]}
        />
      </div>
      <ErrorMessage error={items.error} />
      {items.isPending ? (
        <Loading />
      ) : (items.data ?? []).length === 0 ? (
        <Empty>{t('common.none')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('items.sku')}</th>
                <th>{t('items.name')}</th>
                <th>{t('items.kind')}</th>
                <th>{t('items.owner')}</th>
                <th>{t('items.category')}</th>
                <th className="num">{t('items.price')}</th>
              </tr>
            </thead>
            <tbody>
              {(items.data ?? []).map((i) => (
                <tr key={i.id} className={i.active ? '' : 'inactive'}>
                  <td>
                    <code>{i.sku}</code>
                  </td>
                  <td>
                    <button type="button" className="row-link" onClick={() => setEditing(i)}>
                      {i.name}
                    </button>
                    {!i.active && <Inactive />}
                  </td>
                  <td>{t(`items.${i.kind}`)}</td>
                  <td>{company(i.immoCompanyId) ?? t('items.generic')}</td>
                  <td>{label(config.row('item-categories', i.categoryId)?.label)}</td>
                  <td className="num">{euros(i.unitPriceCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <ItemDialog
          item={editing === 'new' ? null : editing}
          companies={companies.data ?? []}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            queryClient.invalidateQueries({ queryKey: ['items'] });
          }}
        />
      )}
      <TransferCard section="items" />
    </section>
  );
}

function ItemDialog({ item, companies, onClose, onSaved }: { item: CatalogItem | null; companies: Company[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const config = useConfig();
  const labelled = useLabelled();
  const { values: v, set } = useFormState({
    sku: item?.sku ?? '',
    name: item?.name ?? '',
    kind: item?.kind ?? ('MATERIAL' as const),
    categoryId: item?.categoryId ?? null,
    immoCompanyId: item?.immoCompanyId ?? null,
    purposeId: item?.purposeId ?? null,
    advertisementTypeId: item?.advertisementTypeId ?? null,
    isSignedSticker: item?.isSignedSticker ?? false,
    locale: item?.locale ?? null,
    widthCm: item?.widthCm ?? null,
    heightCm: item?.heightCm ?? null,
    unit: item?.unit ?? 'pcs',
    volumeLiters: item?.volumeLiters ?? 0,
    weightKg: item?.weightKg ?? 0,
    price: item?.unitPriceCents != null ? item.unitPriceCents / 100 : null,
    active: item?.active ?? true,
  });
  const save = useMutation({
    mutationFn: () => {
      const { price, ...rest } = v;
      const body = { ...rest, volumeLiters: v.volumeLiters ?? 0, weightKg: v.weightKg ?? 0, unitPriceCents: price === null ? null : Math.round(price * 100) };
      return item ? api.patch(`/items/${item.id}`, body) : api.post('/items', body);
    },
    onSuccess: onSaved,
  });
  return (
    <Dialog title={item?.name ?? t('common.add')} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="row">
          <TextInput label={t('items.sku')} value={v.sku} onChange={(x) => set('sku', x)} required maxLength={60} />
          <SelectInput label={t('items.kind')} value={v.kind} onChange={(x) => x && set('kind', x)} required options={[{ value: 'MATERIAL' as const, label: t('items.MATERIAL') }, { value: 'TOOL' as const, label: t('items.TOOL') }]} hint={t('items.kindHint')} />
        </div>
        <TextInput label={t('items.name')} value={v.name} onChange={(x) => set('name', x)} required maxLength={200} />
        <div className="row">
          <SelectInput label={t('items.category')} value={v.categoryId} onChange={(x) => set('categoryId', x)} options={labelled(config.list('item-categories'))} />
          <SelectInput label={t('items.owner')} value={v.immoCompanyId} onChange={(x) => set('immoCompanyId', x)} empty={t('items.generic')} options={companies.map((c) => ({ value: c.id, label: c.name }))} />
        </div>
        <div className="row">
          <SelectInput label={t('ads.type')} value={v.advertisementTypeId} onChange={(x) => set('advertisementTypeId', x)} options={labelled(config.list('advertisement-types'))} />
          <SelectInput label={t('items.purpose')} value={v.purposeId} onChange={(x) => set('purposeId', x)} options={labelled(config.list('purposes'))} />
          <SelectInput label={t('items.language')} value={v.locale} onChange={(x) => set('locale', x)} options={(['nl', 'fr', 'en'] as Locale[]).map((l) => ({ value: l, label: l.toUpperCase() }))} />
        </div>
        <Checkbox label={t('items.signedSticker')} checked={v.isSignedSticker} onChange={(x) => set('isSignedSticker', x)} hint={t('items.signedStickerHint')} />
        <div className="row">
          <NumberInput label={t('items.width')} value={v.widthCm} onChange={(x) => set('widthCm', x)} min={1} />
          <NumberInput label={t('items.height')} value={v.heightCm} onChange={(x) => set('heightCm', x)} min={1} />
          <TextInput label={t('items.unit')} value={v.unit} onChange={(x) => set('unit', x)} required maxLength={20} />
        </div>
        <div className="row">
          <NumberInput label={t('items.volume')} value={v.volumeLiters} onChange={(x) => set('volumeLiters', x ?? 0)} min={0} step="any" hint={t('items.volumeHint')} />
          <NumberInput label={t('items.weight')} value={v.weightKg} onChange={(x) => set('weightKg', x ?? 0)} min={0} step="any" />
          <NumberInput label={t('items.priceEuro')} value={v.price} onChange={(x) => set('price', x)} min={0} step={0.01} />
        </div>
        <Checkbox label={t('common.active')} checked={v.active} onChange={(x) => set('active', x)} />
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

// ---------------------------------------------------------------- installation methods

export function MethodsAdmin() {
  const { t, label } = useI18n();
  const config = useConfig();
  const queryClient = useQueryClient();
  const methods = useQuery({ queryKey: ['methods', 'admin'], queryFn: () => api.get<MethodDetail[]>('/installation-methods') });
  const [editing, setEditing] = useState<MethodDetail | 'new' | null>(null);

  return (
    <section>
      <div className="page-header">
        <div>
          <h1>{t('admin.methods')}</h1>
          <p className="muted">{t('methods.about')}</p>
        </div>
        <Button variant="primary" onClick={() => setEditing('new')}>
          {t('common.add')}
        </Button>
      </div>
      <ErrorMessage error={methods.error} />
      {methods.isPending ? (
        <Loading />
      ) : (methods.data ?? []).length === 0 ? (
        <Empty>{t('common.none')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('lists.label')}</th>
                <th>{t('ads.type')}</th>
                <th>{t('methods.grounds')}</th>
                <th className="num">{t('methods.minutes')}</th>
                <th>{t('methods.materials')}</th>
              </tr>
            </thead>
            <tbody>
              {(methods.data ?? []).map((m) => (
                <tr key={m.id} className={m.active ? '' : 'inactive'}>
                  <td>
                    <button type="button" className="row-link" onClick={() => setEditing(m)}>
                      {label(m.label)}
                    </button>
                    {!m.active && <Inactive />}
                  </td>
                  <td>{label(config.row('advertisement-types', m.advertisementTypeId)?.label)}</td>
                  <td>{m.groundTypeIds.map((id) => label(config.row('ground-types', id)?.label)).join(', ')}</td>
                  <td className="num">
                    {m.installMinutes} / {m.removeMinutes} / {m.serviceMinutes}
                  </td>
                  <td>{m.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <MethodDialog
          method={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            queryClient.invalidateQueries({ queryKey: ['methods'] });
          }}
        />
      )}
      <TransferCard section="methods" />
    </section>
  );
}

type BomLine = { itemId: string; quantity: number; returnedOnRemoval: boolean };

function MethodDialog({ method, onClose, onSaved }: { method: MethodDetail | null; onClose: () => void; onSaved: () => void }) {
  const { t, label } = useI18n();
  const config = useConfig();
  const labelled = useLabelled();
  const items = useQuery({ queryKey: ['items', 'admin', 'all-active'], queryFn: () => api.get<CatalogItem[]>('/items?active=true') });
  const { values: v, set } = useFormState({
    code: method?.code ?? '',
    label: method?.label ?? (emptyLabels() as Labels),
    description: method?.description ?? '',
    advertisementTypeId: method?.advertisementTypeId ?? null,
    maxWidthCm: method?.maxWidthCm ?? null,
    maxHeightCm: method?.maxHeightCm ?? null,
    installMinutes: method?.installMinutes ?? null,
    removeMinutes: method?.removeMinutes ?? null,
    serviceMinutes: method?.serviceMinutes ?? null,
    active: method?.active ?? true,
    groundTypeIds: method?.groundTypeIds ?? [],
    realEstateTypeIds: method?.realEstateTypeIds ?? [],
    items: (method?.items ?? []).map((i): BomLine => ({ itemId: i.itemId, quantity: i.quantity, returnedOnRemoval: i.returnedOnRemoval })),
  });
  const [adding, setAdding] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const body = { ...v, description: v.description.trim() || null };
      return method ? api.patch(`/installation-methods/${method.id}`, body) : api.post('/installation-methods', body);
    },
    onSuccess: onSaved,
  });
  const itemName = (id: string) => {
    const i = items.data?.find((x) => x.id === id) ?? method?.items.find((x) => x.itemId === id);
    return i ? `${i.sku} · ${i.name}` : id;
  };
  const setLine = (index: number, line: Partial<BomLine>) => set('items', v.items.map((l, i) => (i === index ? { ...l, ...line } : l)));

  return (
    <Dialog title={method ? label(method.label) : t('common.add')} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <LabelsInput label={t('lists.label')} value={v.label} onChange={(x) => set('label', x)} />
        <div className="row">
          <TextInput label={t('lists.code')} value={v.code} onChange={(x) => set('code', x.toUpperCase().replace(/[^A-Z0-9_]/g, '_'))} required pattern="[A-Z][A-Z0-9_]*" />
          <SelectInput label={t('ads.type')} value={v.advertisementTypeId} onChange={(x) => set('advertisementTypeId', x)} options={labelled(config.list('advertisement-types'))} required />
        </div>
        <Field label={t('methods.description')}>
          <textarea rows={3} value={v.description} onChange={(e) => set('description', e.target.value)} maxLength={2000} />
        </Field>
        <div className="row">
          <NumberInput label={t('methods.installMinutes')} value={v.installMinutes} onChange={(x) => set('installMinutes', x)} min={1} required />
          <NumberInput label={t('methods.removeMinutes')} value={v.removeMinutes} onChange={(x) => set('removeMinutes', x)} min={1} required />
          <NumberInput label={t('methods.serviceMinutes')} value={v.serviceMinutes} onChange={(x) => set('serviceMinutes', x)} min={1} required />
        </div>
        <div className="row">
          <NumberInput label={t('methods.maxWidth')} value={v.maxWidthCm} onChange={(x) => set('maxWidthCm', x)} min={1} />
          <NumberInput label={t('methods.maxHeight')} value={v.maxHeightCm} onChange={(x) => set('maxHeightCm', x)} min={1} />
        </div>
        <CheckboxGroup label={t('methods.grounds')} values={v.groundTypeIds} onChange={(x) => set('groundTypeIds', x)} options={labelled(config.list('ground-types'))} hint={t('methods.groundsHint')} />
        <CheckboxGroup label={t('methods.realEstateTypes')} values={v.realEstateTypeIds} onChange={(x) => set('realEstateTypeIds', x)} options={labelled(config.list('real-estate-types'))} hint={t('methods.realEstateHint')} />

        <fieldset className="checkbox-group">
          <legend className="field-label">{t('methods.materials')}</legend>
          {v.items.length > 0 && (
            <table className="table compact">
              <tbody>
                {v.items.map((line, index) => (
                  <tr key={line.itemId}>
                    <td>{itemName(line.itemId)}</td>
                    <td>
                      <input type="number" className="narrow" min={0.01} step="any" required value={line.quantity} onChange={(e) => setLine(index, { quantity: Number(e.target.value) })} aria-label={t('stock.quantity')} />
                    </td>
                    <td>
                      <label className="inline">
                        <input type="checkbox" checked={line.returnedOnRemoval} onChange={(e) => setLine(index, { returnedOnRemoval: e.target.checked })} /> {t('methods.returned')}
                      </label>
                    </td>
                    <td className="num">
                      <Button variant="link" onClick={() => set('items', v.items.filter((_, i) => i !== index))}>
                        {t('common.remove')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="row">
            <SelectInput
              label={t('methods.addItem')}
              value={adding}
              onChange={setAdding}
              options={(items.data ?? []).filter((i) => !v.items.some((l) => l.itemId === i.id)).map((i) => ({ value: i.id, label: `${i.sku} · ${i.name}` }))}
            />
            <Button
              disabled={!adding}
              onClick={() => {
                if (!adding) return;
                set('items', [...v.items, { itemId: adding, quantity: 1, returnedOnRemoval: items.data?.find((i) => i.id === adding)?.kind === 'MATERIAL' }]);
                setAdding(null);
              }}
            >
              {t('common.add')}
            </Button>
          </div>
          <span className="field-hint">{t('methods.materialsHint')}</span>
        </fieldset>

        <Checkbox label={t('common.active')} checked={v.active} onChange={(x) => set('active', x)} />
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
