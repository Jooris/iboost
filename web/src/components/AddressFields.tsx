import type { Address, LatLng } from '../api/types';
import { useI18n } from '../i18n/i18n-context';
import { AddressSearch } from './AddressSearch';
import { TextInput } from './form';

/**
 * Street, number, box, postal code and city, with address search above them when the server
 * has it. A chosen address fills the fields and, through `onLocation`, places the pin.
 */
export function AddressFields({ value, onChange, onLocation, near }: { value: Address; onChange: (a: Address) => void; onLocation?: (p: LatLng) => void; near?: LatLng | null }) {
  const { t } = useI18n();
  const set = (key: keyof Address) => (v: string) => onChange({ ...value, [key]: key === 'box' ? v || null : v });
  return (
    <>
      <AddressSearch
        near={near}
        onSelect={(s) => {
          onChange({ ...value, street: s.street, houseNumber: s.houseNumber, box: null, postalCode: s.postalCode, city: s.city });
          onLocation?.(s.location);
        }}
      />
      <div className="row">
        <TextInput label={t('address.street')} value={value.street} onChange={set('street')} required autoComplete="address-line1" />
        <TextInput label={t('address.number')} value={value.houseNumber} onChange={set('houseNumber')} required />
        <TextInput label={t('address.box')} value={value.box} onChange={set('box')} />
      </div>
      <div className="row">
        <TextInput label={t('address.postalCode')} value={value.postalCode} onChange={set('postalCode')} required autoComplete="postal-code" />
        <TextInput label={t('address.city')} value={value.city} onChange={set('city')} required autoComplete="address-level2" />
      </div>
    </>
  );
}
