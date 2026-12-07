import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import type { DayPlan } from '../api/types';
import { MapView } from '../components/MapView';
import { planGeometry } from '../components/map';
import { PlanStops } from '../components/PlanStops';
import { Button, Empty, ErrorMessage, Loading } from '../components/ui';
import { addDays, today } from '../dates';
import { useI18n } from '../i18n/i18n-context';

/** The installer's day: the published plan, stop by stop. */
export function MyDayPage() {
  const { t, date } = useI18n();
  const [day, setDay] = useState(today);
  const plans = useQuery({ queryKey: ['day-plans', 'mine', day], queryFn: () => api.get<DayPlan[]>('/day-plans', { from: day, to: day }) });
  const plan = plans.data?.[0];
  const [showMap, setShowMap] = useState(false);

  return (
    <section className="my-day">
      <div className="day-switcher">
        <Button onClick={() => setDay(addDays(day, -1))} aria-label={t('plan.previousDay')}>
          ‹
        </Button>
        <h1>{day === today() ? t('plan.today') : date(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
        <Button onClick={() => setDay(addDays(day, 1))} aria-label={t('plan.nextDay')}>
          ›
        </Button>
      </div>
      <ErrorMessage error={plans.error} />
      {plans.isPending ? (
        <Loading />
      ) : !plan ? (
        <Empty>{t('plan.nothingToday')}</Empty>
      ) : (
        <>
          <p className="muted">
            {plan.licensePlate} · {t('plan.summary', { jobs: plan.stops.reduce((n, s) => n + s.jobs.length, 0), min: Math.round((plan.totalDriveSeconds ?? 0) / 60), km: Math.round((plan.totalDistanceMeters ?? 0) / 1000) })}
          </p>
          <Button onClick={() => setShowMap((s) => !s)}>{showMap ? t('plan.hideMap') : t('plan.showMap')}</Button>
          {showMap && <MapView {...planGeometry(plan)} />}
          <PlanStops plan={plan} flow scale={1.6} showNavigation />
        </>
      )}
    </section>
  );
}
