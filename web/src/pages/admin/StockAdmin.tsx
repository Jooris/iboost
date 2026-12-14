import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api/client';
import type { CatalogItem, StockLevel, StockLocation, StockMovement } from '../../api/types';
import { NumberInput, SelectInput, TextInput } from '../../components/form';
import { Button, Card, Dialog, Empty, ErrorMessage, Loading } from '../../components/ui';
import { useI18n } from '../../i18n/i18n-context';
import { TransferCard } from '../../components/TransferCard';

const PAGE = 50;

/** Stock per warehouse or van, its movements, and moving or counting it. */
export function StockAdmin() {
  const { t, date, time } = useI18n();
  const locations = useQuery({ queryKey: ['stock', 'locations'], queryFn: () => api.get<StockLocation[]>('/stock/locations') });
  const [picked, setPicked] = useState<string | null>(null);
  const [includeEmpty, setIncludeEmpty] = useState(false);
  const [dialog, setDialog] = useState<{ kind: 'move' | 'count'; itemId?: string } | null>(null);
  const [before, setBefore] = useState<string[]>([]);
  const own = (locations.data ?? []).filter((l) => l.type !== 'SITE');
  const locationId = picked ?? own[0]?.id ?? null;

  const levels = useQuery({
    queryKey: ['stock', 'levels', locationId, includeEmpty],
    queryFn: () => api.get<StockLevel[]>(`/stock/levels?locationId=${locationId}${includeEmpty ? '&includeEmpty=true' : ''}`),
    enabled: !!locationId,
  });
  const cursor = before.at(-1);
  const movements = useQuery({
    queryKey: ['stock', 'movements', locationId, cursor],
    queryFn: () => api.get<StockMovement[]>(`/stock/movements?locationId=${locationId}&limit=${PAGE}${cursor ? `&before=${cursor}` : ''}`),
    enabled: !!locationId,
  });
  const items = useQuery({ queryKey: ['items', 'admin', 'all'], queryFn: () => api.get<CatalogItem[]>('/items?kind=MATERIAL') });

  const locationName = (id: string | null) => {
    if (!id) return t('stock.outside');
    const l = locations.data?.find((x) => x.id === id);
    if (!l) return '?';
    if (l.type === 'WAREHOUSE') return l.warehouseName ?? '';
    if (l.type === 'VAN') return t('stock.van', { plate: l.vanPlate ?? '' });
    return t('stock.site', { address: l.projectAddress ?? '' });
  };
  const itemName = (id: string) => {
    const i = items.data?.find((x) => x.id === id);
    return i ? `${i.sku} · ${i.name}` : id;
  };

  if (locations.isPending) return <Loading />;
  return (
    <section className="stack">
      <div className="page-header">
        <h1>{t('admin.stock')}</h1>
        <div className="actions">
          <Button onClick={() => setDialog({ kind: 'count' })} disabled={!locationId}>
            {t('stock.count')}
          </Button>
          <Button variant="primary" onClick={() => setDialog({ kind: 'move' })}>
            {t('stock.move')}
          </Button>
        </div>
      </div>
      <ErrorMessage error={locations.error} />
      {own.length === 0 ? (
        <Empty>{t('stock.noLocations')}</Empty>
      ) : (
        <>
          <div className="toolbar filters">
            <SelectInput
              label={t('stock.location')}
              value={locationId}
              onChange={(v) => {
                setPicked(v);
                setBefore([]);
              }}
              required
              options={own.map((l) => ({ value: l.id, label: locationName(l.id) }))}
            />
            <label className="inline">
              <input type="checkbox" checked={includeEmpty} onChange={(e) => setIncludeEmpty(e.target.checked)} /> {t('stock.includeEmpty')}
            </label>
          </div>

          <Card title={t('stock.levels')}>
          <ErrorMessage error={levels.error} />
          {levels.isPending ? (
            <Loading />
          ) : (levels.data ?? []).length === 0 ? (
            <Empty>{t('stock.empty')}</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('items.sku')}</th>
                    <th>{t('items.name')}</th>
                    <th className="num">{t('stock.quantity')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {(levels.data ?? []).map((l) => (
                    <tr key={l.itemId}>
                      <td>
                        <code>{l.sku}</code>
                      </td>
                      <td>{l.name}</td>
                      <td className="num">
                        {l.quantity} {l.unit}
                      </td>
                      <td className="num">
                        <Button variant="link" onClick={() => setDialog({ kind: 'count', itemId: l.itemId })}>
                          {t('stock.count')}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          </Card>

          <Card title={t('stock.movements')}>
          <ErrorMessage error={movements.error} />
          {movements.isPending ? (
            <Loading />
          ) : (movements.data ?? []).length === 0 ? (
            <Empty>{t('stock.noMovements')}</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table compact">
                <thead>
                  <tr>
                    <th>{t('stock.when')}</th>
                    <th>{t('items.name')}</th>
                    <th className="num">{t('stock.quantity')}</th>
                    <th>{t('stock.from')}</th>
                    <th>{t('stock.to')}</th>
                    <th>{t('stock.reason')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(movements.data ?? []).map((m) => (
                    <tr key={m.id}>
                      <td>
                        {date(m.createdAt)} {time(m.createdAt)}
                      </td>
                      <td>{itemName(m.itemId)}</td>
                      <td className={`num ${m.toLocationId === locationId ? 'plus' : 'minus'}`}>
                        {m.toLocationId === locationId ? '+' : '−'}
                        {m.quantity}
                      </td>
                      <td>{locationName(m.fromLocationId)}</td>
                      <td>{locationName(m.toLocationId)}</td>
                      <td>{m.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {(before.length > 0 || movements.data?.length === PAGE) && (
            <div className="actions card-foot">
              {before.length > 0 && <Button className="small" onClick={() => setBefore(before.slice(0, -1))}>‹ {t('stock.newer')}</Button>}
              {movements.data?.length === PAGE && <Button className="small" onClick={() => setBefore([...before, movements.data!.at(-1)!.id])}>{t('stock.older')} ›</Button>}
            </div>
          )}
          </Card>
        </>
      )}

      {dialog?.kind === 'move' && (
        <MoveDialog
          locations={own.map((l) => ({ value: l.id, label: locationName(l.id) }))}
          items={items.data ?? []}
          defaultFrom={locationId}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'count' && locationId && (
        <CountDialog
          locationId={locationId}
          locationName={locationName(locationId)}
          items={items.data ?? []}
          itemId={dialog.itemId ?? null}
          current={(id) => levels.data?.find((l) => l.itemId === id)?.quantity ?? 0}
          onClose={() => setDialog(null)}
        />
      )}
      <TransferCard section="stock" />
    </section>
  );
}

const useStockMutation = <T,>(fn: (body: T) => Promise<unknown>, onClose: () => void) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stock'] });
      onClose();
    },
  });
};

function MoveDialog({ locations, items, defaultFrom, onClose }: { locations: { value: string; label: string }[]; items: CatalogItem[]; defaultFrom: string | null; onClose: () => void }) {
  const { t } = useI18n();
  const [itemId, setItemId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState<number | null>(1);
  const [from, setFrom] = useState<string | null>(defaultFrom);
  const [to, setTo] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const move = useStockMutation(() => api.post('/stock/movements', { itemId, quantity, fromLocationId: from, toLocationId: to, reason }), onClose);
  return (
    <Dialog title={t('stock.move')} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          move.mutate(undefined);
        }}
      >
        <SelectInput label={t('items.name')} value={itemId} onChange={setItemId} required options={items.filter((i) => i.active).map((i) => ({ value: i.id, label: `${i.sku} · ${i.name}` }))} />
        <NumberInput label={t('stock.quantity')} value={quantity} onChange={setQuantity} required min={0.01} step="any" />
        <div className="row">
          <SelectInput label={t('stock.from')} value={from} onChange={setFrom} empty={t('stock.outsideIn')} options={locations} />
          <SelectInput label={t('stock.to')} value={to} onChange={setTo} empty={t('stock.outsideOut')} options={locations} />
        </div>
        <TextInput label={t('stock.reason')} value={reason} onChange={setReason} required maxLength={500} placeholder={t('stock.reasonExample')} />
        <ErrorMessage error={move.error} />
        <div className="actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={move.isPending} disabled={!from && !to}>
            {t('stock.move')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function CountDialog({ locationId, locationName, items, itemId: initialItem, current, onClose }: { locationId: string; locationName: string; items: CatalogItem[]; itemId: string | null; current: (itemId: string) => number; onClose: () => void }) {
  const { t } = useI18n();
  const [itemId, setItemId] = useState<string | null>(initialItem);
  const [counted, setCounted] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const count = useStockMutation(() => api.post('/stock/counts', { locationId, itemId, countedQuantity: counted, reason: reason.trim() || undefined }), onClose);
  return (
    <Dialog title={`${t('stock.count')} · ${locationName}`} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          count.mutate(undefined);
        }}
      >
        <SelectInput label={t('items.name')} value={itemId} onChange={setItemId} required options={items.map((i) => ({ value: i.id, label: `${i.sku} · ${i.name}` }))} />
        <NumberInput label={t('stock.counted')} value={counted} onChange={setCounted} required min={0} step="any" hint={itemId ? t('stock.bookedNow', { n: current(itemId) }) : undefined} />
        <TextInput label={t('stock.reason')} value={reason} onChange={setReason} maxLength={500} />
        <ErrorMessage error={count.error} />
        <div className="actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={count.isPending}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
