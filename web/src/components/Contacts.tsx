import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import type { Contact } from '../api/types';
import { useAuth, useUser } from '../auth/auth-context';
import { useI18n } from '../i18n/i18n-context';
import type { MessageKey } from '../i18n/messages';
import { Button, Dialog, ErrorMessage, Field } from './ui';

/** "tel:" wants the number without spaces or punctuation (a leading + stays). */
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

/**
 * Call buttons for the people this user can reach about the work: for ImmoBoost the customer's
 * requester and agent, for the customer the installer and the planner. Nothing when nobody has a
 * phone number.
 */
export function CallButtons({ contacts = [] }: { contacts?: Contact[] }) {
  const { t } = useI18n();
  if (contacts.length === 0) return null;
  return (
    <div className="call-buttons" aria-label={t('contacts.title')}>
      {contacts.map((c) => (
        <a key={`${c.role}-${c.userId}`} className="btn btn-secondary call-button" href={telHref(c.phone)} title={c.phone}>
          📞 <span>{t('contacts.call', { name: c.name })}</span>
          <span className="muted small-text">{t(`contacts.role.${c.role}` as MessageKey)}</span>
        </a>
      ))}
    </div>
  );
}

/** The user's own phone number, so colleagues and customers can call them. */
export function PhoneDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const user = useUser();
  const { refresh } = useAuth();
  const [phone, setPhone] = useState(user.phone ?? '');
  const save = useMutation({
    mutationFn: () => api.patch('/users/me', { phone: phone.trim() || null }),
    onSuccess: async () => {
      await refresh();
      onClose();
    },
  });
  return (
    <Dialog title={t('contacts.myPhone')} open onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <p className="muted small">{t(user.role === 'IMMO_AGENT' || user.role === 'IMMO_ADMIN' ? 'contacts.myPhoneHintImmo' : 'contacts.myPhoneHint')}</p>
        <Field label={t('users.phone')}>
          <input type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+32 470 12 34 56" />
        </Field>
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
