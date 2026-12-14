import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api/client';
import type { Address, AdminUser, LatLng, Van, Warehouse } from '../../api/types';
import { AddressFields } from '../../components/AddressFields';
import { addressOf, emptyAddress } from '../../components/address';
import { Checkbox, NumberInput, SelectInput, TextInput } from '../../components/form';
import { useFormState } from '../../components/form-state';
import type { MapMarker } from '../../components/map';
import { MapView } from '../../components/MapView';
import { Button, Card, Dialog, Empty, ErrorMessage, Field, Inactive, Loading } from '../../components/ui';
import { formatAddress } from '../../format';
import { useI18n } from '../../i18n/i18n-context';
import { fullName, useInstallers } from './admin-shared';
import { TransferCard } from '../../components/TransferCard';

/** Warehouses and vans: where stock is kept and where installers start their day. */
export function FleetAdmin() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const warehouses = useQuery({ queryKey: ['warehouses'], queryFn: () => api.get<Warehouse[]>('/warehouses') });
  const vans = useQuery({ queryKey: ['vans'], queryFn: () => api.get<Van[]>('/vans') });
  const installers = useInstallers();
  const [warehouse, setWarehouse] = useState<Warehouse | 'new' | null>(null);
  const [van, setVan] = useState<Van | 'new' | null>(null);
  const installer = (id: string | null) => installers.data?.find((u) => u.id === id);
  const saved = (key: string) => () => {
    setWarehouse(null);
    setVan(null);
    queryClient.invalidateQueries({ queryKey: [key] });
    queryClient.invalidateQueries({ queryKey: ['stock'] });
  };
  const markers: MapMarker[] = [
    ...(warehouses.data ?? []).flatMap((w): MapMarker[] => (w.location && w.active ? [{ position: w.location, kind: 'warehouse', label: 'W' }] : [])),
    ...(vans.data ?? []).flatMap((v): MapMarker[] => (v.location && v.active ? [{ position: v.location, kind: 'home' }] : [])),
  ];

  return (
    <section className="stack">
      <div className="page-header">
        <h1>{t('admin.fleet')}</h1>
      </div>
      {markers.length > 0 && <MapView markers={markers} className="map-small" />}

      <Card title={t('fleet.warehouses')} actions={<Button className="small" onClick={() => setWarehouse('new')}>{t('common.add')}</Button>}>
      <ErrorMessage error={warehouses.error} />
      {warehouses.isPending ? (
        <Loading />
      ) : (warehouses.data ?? []).length === 0 ? (
        <Empty>{t('common.none')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <tbody>
              {(warehouses.data ?? []).map((w) => (
                <tr key={w.id} className={w.active ? '' : 'inactive'}>
                  <td>
                    <button type="button" className="row-link" onClick={() => setWarehouse(w)}>
                      {w.name}
                    </button>
                    {!w.active && <Inactive />}
                  </td>
                  <td>{formatAddress(w)}</td>
                  <td>{w.location ? '' : <span className="badge badge-warning">{t('fleet.noLocation')}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </Card>

      <Card title={t('fleet.vans')} subtitle={t('fleet.vansAbout')} actions={<Button className="small" onClick={() => setVan('new')}>{t('common.add')}</Button>}>
      <ErrorMessage error={vans.error} />
      {vans.isPending ? (
        <Loading />
      ) : (vans.data ?? []).length === 0 ? (
        <Empty>{t('common.none')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('fleet.plate')}</th>
                <th>{t('fleet.installer')}</th>
                <th>{t('fleet.home')}</th>
                <th className="num">{t('fleet.capacity')}</th>
              </tr>
            </thead>
            <tbody>
              {(vans.data ?? []).map((v) => {
                const u = installer(v.installerId);
                return (
                  <tr key={v.id} className={v.active ? '' : 'inactive'}>
                    <td>
                      <button type="button" className="row-link" onClick={() => setVan(v)}>
                        {v.licensePlate}
                      </button>{' '}
                      {v.name && <span className="muted">{v.name}</span>}
                      {!v.active && <Inactive />}
                    </td>
                    <td>{u ? fullName(u) : <span className="muted">{t('fleet.noInstaller')}</span>}</td>
                    <td>
                      {formatAddress(v)} {!v.location && <span className="muted">· {t('fleet.noLocation')}</span>}
                    </td>
                    <td className="num">
                      {v.capacityLiters} l · {v.maxPayloadKg} kg
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      </Card>

      {warehouse && <WarehouseDialog warehouse={warehouse === 'new' ? null : warehouse} onClose={() => setWarehouse(null)} onSaved={saved('warehouses')} />}
      {van && (
        <VanDialog
          van={van === 'new' ? null : van}
          installers={installers.data ?? []}
          takenBy={(id) => vans.data?.find((x) => x.installerId === id && x.id !== (van === 'new' ? null : van.id))}
          onClose={() => setVan(null)}
          onSaved={saved('vans')}
        />
      )}
      <TransferCard section="fleet" />
    </section>
  );
}

function LocationPicker({ value, onChange, kind }: { value: LatLng | null; onChange: (p: LatLng | null) => void; kind: MapMarker['kind'] }) {
  const { t } = useI18n();
  return (
    <Field label={t('projects.location')} hint={t('fleet.locationHint')}>
      <MapView markers={value ? [{ position: value, kind }] : []} onPick={onChange} className="map-small" />
    </Field>
  );
}

function WarehouseDialog({ warehouse, onClose, onSaved }: { warehouse: Warehouse | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(warehouse?.name ?? '');
  const [address, setAddress] = useState<Address>(warehouse ? addressOf(warehouse) : emptyAddress());
  const [location, setLocation] = useState<LatLng | null>(warehouse?.location ?? null);
  const [active, setActive] = useState(warehouse?.active ?? true);
  const save = useMutation({
    mutationFn: () => {
      const body = { name, ...address, location, active };
      return warehouse ? api.patch(`/warehouses/${warehouse.id}`, body) : api.post('/warehouses', body);
    },
    onSuccess: onSaved,
  });
  return (
    <Dialog title={warehouse?.name ?? t('fleet.warehouses')} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <TextInput label={t('companies.name')} value={name} onChange={setName} required maxLength={100} />
        <AddressFields value={address} onChange={setAddress} onLocation={setLocation} />
        <LocationPicker value={location} onChange={setLocation} kind="warehouse" />
        <Checkbox label={t('common.active')} checked={active} onChange={setActive} />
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

function VanDialog({ van, installers, takenBy, onClose, onSaved }: { van: Van | null; installers: AdminUser[]; takenBy: (installerId: string) => Van | undefined; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const { values: v, set } = useFormState({
    licensePlate: van?.licensePlate ?? '',
    name: van?.name ?? '',
    installerId: van?.installerId ?? null,
    capacityLiters: van?.capacityLiters ?? null,
    maxPayloadKg: van?.maxPayloadKg ?? null,
    active: van?.active ?? true,
  });
  const [address, setAddress] = useState<Address>(van ? addressOf(van) : emptyAddress());
  const [location, setLocation] = useState<LatLng | null>(van?.location ?? null);
  const save = useMutation({
    mutationFn: () => {
      const body = { ...v, name: v.name.trim() || null, ...address, location };
      return van ? api.patch(`/vans/${van.id}`, body) : api.post('/vans', body);
    },
    onSuccess: onSaved,
  });
  const other = v.installerId ? takenBy(v.installerId) : undefined;
  return (
    <Dialog title={van?.licensePlate ?? t('fleet.vans')} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="row">
          <TextInput label={t('fleet.plate')} value={v.licensePlate} onChange={(x) => set('licensePlate', x.toUpperCase())} required maxLength={20} />
          <TextInput label={t('fleet.vanName')} value={v.name} onChange={(x) => set('name', x)} maxLength={100} />
        </div>
        <SelectInput
          label={t('fleet.installer')}
          value={v.installerId}
          onChange={(x) => set('installerId', x)}
          empty={t('fleet.noInstaller')}
          options={installers.filter((u) => u.active).map((u) => ({ value: u.id, label: fullName(u) }))}
          hint={other ? t('fleet.installerTaken', { plate: other.licensePlate }) : undefined}
        />
        <div className="row">
          <NumberInput label={t('fleet.capacityLiters')} value={v.capacityLiters} onChange={(x) => set('capacityLiters', x)} required min={1} step="any" />
          <NumberInput label={t('fleet.payloadKg')} value={v.maxPayloadKg} onChange={(x) => set('maxPayloadKg', x)} required min={1} step="any" />
        </div>
        <p className="field-hint">{t('fleet.homeHint')}</p>
        <AddressFields value={address} onChange={setAddress} onLocation={setLocation} />
        <LocationPicker value={location} onChange={setLocation} kind="home" />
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
