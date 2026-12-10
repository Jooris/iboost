import { useState } from 'react';
import type { DayPlan } from '../api/types';
import { useI18n } from '../i18n/i18n-context';
import { planGeometry } from './map';
import { MapView } from './MapView';
import { Dialog } from './ui';

/**
 * A small map of an installer's planned route: the stops, numbered in order, joined by a line
 * (straight from stop to stop, not along the roads). A click shows it large. Nothing without
 * stops on the map.
 */
export function RouteMinimap({ plan }: { plan: DayPlan }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const { markers, route } = planGeometry(plan);
  if (markers.length === 0) return null;
  const title = t('plan.routeOf', { name: plan.installerName });
  return (
    <>
      <button type="button" className="route-minimap" onClick={() => setOpen(true)} aria-label={t('plan.routeShow', { name: plan.installerName })} title={t('plan.routeShow', { name: plan.installerName })}>
        <MapView markers={markers} route={route} interactive={false} className="map-mini" />
      </button>
      <Dialog title={title} open={open} onClose={() => setOpen(false)}>
        <MapView markers={markers} route={route} className="map-tall" />
      </Dialog>
    </>
  );
}
