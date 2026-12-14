import { useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '../i18n/i18n-context';
import type { MessageKey } from '../i18n/messages';
import { usePush, type PushState } from '../push';
import { Button, ErrorMessage } from './ui';

const labelFor: Record<Exclude<PushState, 'hidden'>, MessageKey> = {
  on: 'push.state.on',
  off: 'push.state.off',
  denied: 'push.state.denied',
  unsupported: 'push.state.unavailable',
  'ios-install': 'push.state.unavailable',
};

/**
 * The 🔔 button by the user: 🔔 when notifications are on on this device, 🔕 when not, with a dot
 * when they were never set here. It opens a small panel with the state and what to do. The
 * browser asks permission only after a click on "Turn on notifications".
 */
export function PushButton({ planner = false, className }: { planner?: boolean; className?: string }) {
  const { t } = useI18n();
  const push = usePush();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  if (push.state === 'hidden') return null;
  const label = t(push.fresh ? 'push.state.new' : labelFor[push.state]);

  return (
    <div className={`push-button ${className ?? ''}`} ref={ref}>
      <button
        ref={trigger}
        type="button"
        className="icon-button push-bell"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <span aria-hidden="true">{push.state === 'on' ? '🔔' : '🔕'}</span>
        {push.fresh && <span className="nav-dot" aria-hidden="true" />}
      </button>
      {open && (
        <div className="push-panel" id={panelId} role="dialog" aria-label={t('push.heading')}>
          <strong className="push-panel-title">🔔 {t('push.heading')}</strong>
          {push.state === 'on' ? (
            <>
              <p className="small">{t('push.onDevice')}</p>
              <ErrorMessage error={push.error} />
              <Button className="small" busy={push.busy} onClick={push.disable}>
                {t('push.off')}
              </Button>
            </>
          ) : push.state === 'off' ? (
            <>
              <p className="small">{t(planner ? 'push.introPlanner' : 'push.intro')}</p>
              <ErrorMessage error={push.error} />
              <Button variant="primary" busy={push.busy} onClick={push.enable}>
                {t('push.enable')}
              </Button>
            </>
          ) : (
            <p className="small">{t(push.state === 'denied' ? 'push.deniedBrowser' : push.state === 'ios-install' ? 'push.iosInstall' : 'push.unsupported')}</p>
          )}
        </div>
      )}
    </div>
  );
}
