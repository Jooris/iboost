import { useState } from 'react';
import { useI18n } from '../i18n/i18n-context';
import { usePush } from '../push';
import { Button, Card, ErrorMessage } from './ui';

/** Where "Not now" keeps until when the card stays away on this device. */
const SNOOZE_KEY = 'immoboost.push.snoozedUntil';
const SNOOZE_DAYS = 7;

const snoozed = () => {
  try {
    return Date.now() < Number(localStorage.getItem(SNOOZE_KEY) ?? 0);
  } catch {
    return false;
  }
};

/**
 * Push notifications on this device, on "My day": a card to turn them on (or put off for a week),
 * a small line when they are on or when the device can't, and nothing when the server has no push.
 */
export function PushCard() {
  const { t } = useI18n();
  const push = usePush();
  const [hidden, setHidden] = useState(snoozed);

  const notNow = () => {
    try {
      localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_DAYS * 24 * 60 * 60 * 1000));
    } catch {
      // No storage (private mode): it stays away until the page reloads.
    }
    setHidden(true);
  };

  switch (push.state) {
    case 'hidden':
      return null;
    case 'on':
      return (
        <div className="muted small push-on">
          🔔 {t('push.on')} ·{' '}
          <Button variant="link" className="small" busy={push.busy} onClick={push.disable}>
            {t('push.off')}
          </Button>
          <ErrorMessage error={push.error} />
        </div>
      );
    case 'off':
      if (hidden) return null;
      return (
        <Card title={`🔔 ${t('push.title')}`} className="push-card">
          <p className="small">{t('push.intro')}</p>
          <ErrorMessage error={push.error} />
          <div className="push-actions">
            <Button variant="primary" className="big" busy={push.busy} onClick={push.enable}>
              {t('push.enable')}
            </Button>
            <Button variant="ghost" onClick={notNow}>
              {t('push.notNow')}
            </Button>
          </div>
        </Card>
      );
    default:
      return (
        <p className="muted small push-note">
          🔕 {t(push.state === 'ios-install' ? 'push.iosInstall' : push.state === 'denied' ? 'push.denied' : 'push.unsupported')}
        </p>
      );
  }
}
