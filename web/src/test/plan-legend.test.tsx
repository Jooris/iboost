import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DayPlan, PlanStop } from '../api/types';
import { PlanLegend } from '../components/PlanLegend';
import { PlanStops } from '../components/PlanStops';
import { fakeApi, renderApp } from './render';

const labels = (nl: string) => ({ nl, fr: nl, en: nl });
const row = (id: string, code: string, nl: string, extra = {}) => ({ id, code, label: labels(nl), sortOrder: 10, active: true, ...extra });
const config = {
  lists: {
    'job-statuses': [row('st1', 'PLANNED', 'Gepland', { phase: 'PLANNED' })],
    'job-types': [
      row('t-install', 'INSTALL', 'Plaatsen', { effect: 'INSTALL' }),
      row('t-sticker', 'STICKER', 'Sticker', { effect: 'STICKER' }),
      row('t-loose', 'LOOSE', 'Los'),
    ],
  },
  settings: {},
};

const job = (id: string, typeId: string) => ({ id, typeId, statusId: 'st1', phase: 'PLANNED' as const, deadline: '2026-12-10', estimatedMinutes: 30, description: null });
const stop = (id: string, street: string, jobs: PlanStop['jobs'], hour: number): PlanStop => ({
  id, sequence: hour, type: 'JOB', plannedArrival: `2026-12-08T${String(hour).padStart(2, "0")}:00:00Z`, plannedDeparture: `2026-12-08T${String(hour).padStart(2, "0")}:45:00Z`, driveSecondsFromPrevious: 0, distanceMetersFromPrevious: 0,
  projectId: id, project: { street, houseNumber: '1', box: null, postalCode: '9000', city: 'Gent', accessNotes: null, immoCompany: null, location: { lat: 51, lng: 3.7 } }, warehouse: null, jobs, loads: [],
});
const plan: DayPlan = {
  id: 'p1', date: '2026-12-08', status: 'PUBLISHED', installerId: 'i1', installerName: 'Tom', licensePlate: '1-ABC-123', totalDriveSeconds: 0, totalDistanceMeters: 0,
  stops: [
    stop('s1', 'Kerkstraat', [job('j1', 't-install')], 8),
    stop('s2', 'Molenstraat', [job('j2', 't-install'), job('j3', 't-sticker')], 10),
    stop('s3', 'Veldstraat', [job('j4', 't-loose')], 12),
  ],
};

const block = (street: string) => screen.getByText(new RegExp(street)).closest('li.tl-blk') as HTMLElement;

describe('planner colours', () => {
  beforeEach(() => fakeApi({ 'GET /api/auth/me': [401, {}], 'GET /api/config': [200, config] }));

  it('gives a stop with two effects its own mixed colour, and names the kinds in its tooltip', async () => {
    renderApp(<PlanStops plan={plan} />);
    await screen.findByRole('link', { name: 'Sticker' }); // the job types have loaded
    expect(block('Kerkstraat')).toHaveClass('eff-install');
    expect(block('Kerkstraat')).toHaveAttribute('title', 'Soorten: Plaatsen');
    const mixed = block('Molenstraat');
    expect(mixed).toHaveClass('eff-multi');
    expect(mixed).not.toHaveClass('eff-sticker');
    expect(mixed).toHaveAttribute('title', 'Soorten: Plaatsen, Sticker');
    expect(mixed.style.getPropertyValue('--eff-stripe')).toContain('var(--eff-sticker-line)');
    expect(block('Veldstraat')).toHaveClass('eff-other');
  });
});

describe('planner legend', () => {
  beforeEach(() => {
    localStorage.clear();
    fakeApi({ 'GET /api/auth/me': [401, {}], 'GET /api/config': [200, config] });
  });

  it('shows every kind of stop with the classes of the timeline, and remembers that it is open', async () => {
    const user = userEvent.setup();
    const { unmount } = renderApp(<PlanLegend week={false} />);
    const toggle = screen.getByRole('button', { name: /Legende/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);

    const items = within(screen.getByRole('list', { name: 'Legende' }));
    for (const text of ['Plaatsen', 'Sticker', 'Weghalen', /Service/, /Gemengd/, 'Ander', 'Depotstop', 'Pauze', /Concept/, /Gepubliceerd/, /Gestart/]) {
      expect(items.getByText(text)).toBeInTheDocument();
    }
    const swatch = (kind: string) => document.querySelector(`[data-legend="${kind}"] .legend-swatch`);
    for (const [kind, cls] of [['INSTALL', 'eff-install'], ['STICKER', 'eff-sticker'], ['REMOVE', 'eff-remove'], ['SERVICE', 'eff-service'], ['MULTI', 'eff-multi'], ['OTHER', 'eff-other'], ['depot', 'tl-depot'], ['break', 'tl-break']]) {
      expect(swatch(kind)).toHaveClass('tl-blk', cls);
    }
    expect(swatch('draft')?.closest('.tl-draft')).not.toBeNull();
    expect(localStorage.getItem('planner.legendOpen')).toBe('1');

    unmount();
    renderApp(<PlanLegend week={false} />);
    expect(screen.getByRole('button', { name: /Legende/ })).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows in the week what the week uses: draft and published plans and the lock', async () => {
    localStorage.setItem('planner.legendOpen', '1');
    renderApp(<PlanLegend week />);
    const items = within(screen.getByRole('list', { name: 'Legende' }));
    expect(items.getByText(/Concept/)).toBeInTheDocument();
    expect(items.getByText(/Gepubliceerd/)).toBeInTheDocument();
    expect(items.getByText(/Gestart/)).toBeInTheDocument();
    expect(items.queryByText('Plaatsen')).toBeNull();
    expect(document.querySelector('[data-legend="draft"] .legend-swatch')).toHaveClass('week-plan', 'draft');
  });
});
