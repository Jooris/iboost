import type { Billboard } from '../api/types';
import { useI18n } from '../i18n/i18n-context';

/** The billboard's picture, or a placeholder when it has none. */
export function BillboardPicture({ billboard, size = 'small' }: { billboard: Pick<Billboard, 'name' | 'pictureUrl'>; size?: 'small' | 'large' }) {
  const { t } = useI18n();
  return billboard.pictureUrl ? (
    <img className={`billboard-picture ${size}`} src={billboard.pictureUrl} alt={t('billboards.pictureOf', { name: billboard.name })} loading="lazy" />
  ) : (
    <span className={`billboard-picture ${size} none`} role="img" aria-label={t('billboards.noPicture')}>
      🪧
    </span>
  );
}
