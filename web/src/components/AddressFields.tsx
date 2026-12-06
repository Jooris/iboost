import type { Address } from '../api/types';
import { useI18n } from '../i18n/i18n-context';
import { TextInput } from './form';

/** Street, number, box, postal code and city. */
export function AddressFields({ value, onChange }: { value: Address; onChange: (a: Address) => void }) {
  const { t } = useI18n();
  const set = (key: keyof Address) => (v: string) => onChange({ ...value, [key]: key === 'box' ? v || null : v });
  return (
    <>
      <div className="row">
        <TextInput label={t('address.street')} value={value.street} onChange={set('street')} required />
        <TextInput label={t('address.number')} value={value.houseNumber} onChange={set('houseNumber')} required />
        <TextInput label={t('address.box')} value={value.box} onChange={set('box')} />
      </div>
      <div className="row">
        <TextInput label={t('address.postalCode')} value={value.postalCode} onChange={set('postalCode')} required />
        <TextInput label={t('address.city')} value={value.city} onChange={set('city')} required />
      </div>
    </>
  );
}
