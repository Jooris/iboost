import { useI18n } from '../i18n/i18n-context';
import type { PlanEdit } from './plan-edits';
import { Button, Dialog, ErrorMessage } from './ui';

/** Asks whether to save a change that goes against the rules: "Move anyway" sends it again with force. */
export function WarningDialog({
  edit,
  lines,
  busy,
  error,
  onForce,
  onCancel,
}: {
  edit: PlanEdit;
  lines: string[];
  busy: boolean;
  error: unknown;
  onForce: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const move = edit.kind === 'move';
  return (
    <Dialog title={move ? t('plan.edit.confirmMove') : t('plan.edit.confirmUnplan')} open onClose={onCancel}>
      <div className="stack">
        <p className="muted">{t('plan.edit.confirmIntro')}</p>
        <ul className="alert alert-warning edit-warnings">
          {lines.map((line) => (
            <li key={line}>⚠ {line}</li>
          ))}
        </ul>
        <ErrorMessage error={error} />
        <div className="actions">
          <Button onClick={onCancel}>{t('common.cancel')}</Button>
          <Button variant="primary" busy={busy} onClick={onForce}>
            {move ? t('plan.edit.forceMove') : t('plan.edit.forceUnplan')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
