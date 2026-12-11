import { useI18n } from '../i18n/i18n-context';
import { usePush } from '../push';
import { Button, Card, ErrorMessage } from './ui';

/**
 * Push notifications on this device: a card to turn them on, an explanation when the device
 * can't (yet), or a small line when they are on. Nothing when the server has no push. For the
 * planner it says they hear when an installer closes their day.
 */
export function PushCard({ planner = false }: { planner?: boolean }) {
  const { t } = useI18n();
  const push = usePush();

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
      return (
        <Card title={`🔔 ${t('push.title')}`} className="push-card">
          <p className="small">{t(planner ? 'push.introPlanner' : 'push.intro')}</p>
          <ErrorMessage error={push.error} />
          <Button variant="primary" className="big" busy={push.busy} onClick={push.enable}>
            {t('push.enable')}
          </Button>
        </Card>
      );
    default:
      return (
        <Card title={`🔔 ${t('push.heading')}`} className="push-card">
          <p className="small">{t(push.state === 'ios-install' ? 'push.iosInstall' : push.state === 'denied' ? 'push.denied' : 'push.unsupported')}</p>
        </Card>
      );
  }
}
