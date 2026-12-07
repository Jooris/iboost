import { useI18n } from '../i18n/i18n-context';

/** Review of finished work by the office. A placeholder: step 5 of the rebuild fills it in. */
export function ReviewPage() {
  const { t } = useI18n();
  return (
    <div className="page-header">
      <div>
        <h1>{t('review.title')}</h1>
        <p className="muted">{t('review.comingSoon')}</p>
      </div>
    </div>
  );
}
