import type { JobPrice } from '../api/types';
import { euros } from '../format';
import { useI18n } from '../i18n/i18n-context';

/** The total of a job, excl. VAT; "no price" when the price list has none for it. */
export function PriceTag({ price }: { price: JobPrice | null | undefined }) {
  const { t } = useI18n();
  if (!price) return null;
  if (price.workCents === null) return <span className="price missing">{t('price.missing')}</span>;
  return (
    <span className="price" title={t('price.exclVat')}>
      {euros(price.totalCents)}
    </span>
  );
}

/** How a job's price is made up: the work, the urgency surcharge and the billable materials. */
export function PriceBreakdown({ price }: { price: JobPrice | null | undefined }) {
  const { t } = useI18n();
  if (!price) return null;
  return (
    <table className="table compact price-breakdown">
      <tbody>
        <tr>
          <td>{t('price.work')}</td>
          <td className="num">{price.workCents === null ? <span className="price missing">{t('price.missing')}</span> : euros(price.workCents)}</td>
        </tr>
        {price.surchargeCents > 0 && (
          <tr>
            <td>{t('price.surcharge', { n: price.surchargePercent })}</td>
            <td className="num">{euros(price.surchargeCents)}</td>
          </tr>
        )}
        {price.materials.map((m) => (
          <tr key={m.itemId}>
            <td>
              {m.quantity} × {m.name} <span className="muted">({euros(m.unitPriceCents)})</span>
            </td>
            <td className="num">{euros(m.totalCents)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th>{t('price.total')}</th>
          <th className="num">{euros(price.totalCents)}</th>
        </tr>
      </tfoot>
    </table>
  );
}
