import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { DatePicker } from '../components/DatePicker';
import { monthWeeks, today } from '../dates';
import { PlanningPage } from '../pages/PlanningPage';
import { fakeApi, renderApp } from './render';

// Leaflet does not draw in jsdom.
vi.mock('../components/MapView', () => ({ MapView: () => <div data-testid="map" /> }));

const plannerApi = () =>
  fakeApi({
    'GET /api/auth/me': [401, {}],
    'GET /api/config': [200, { lists: {}, settings: {} }],
    'GET /api/planning/changes': [200, []],
    'GET /api/users': [200, []],
    'GET /api/day-plans': [200, []],
    'GET /api/jobs': [200, { items: [], nextCursor: null }],
    'GET /api/items': [200, []],
  });

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.search}</output>;
}
const planner = (
  <>
    <PlanningPage />
    <Where />
  </>
);
const where = () => screen.getByTestId('where').textContent ?? '';

describe('planner: the date opens a calendar', () => {
  it('opens the calendar with a click on the date, and opens the chosen day', async () => {
    plannerApi();
    renderApp(planner, { path: '/planning?date=2026-12-15' });
    const label = await screen.findByRole('button', { name: /dinsdag 15 december/i });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await userEvent.click(label);
    const dialog = screen.getByRole('dialog', { name: /december 2026/i });
    expect(within(dialog).getByRole('gridcell', { name: /dinsdag 15 december 2026/i })).toHaveAttribute('aria-selected', 'true');

    await userEvent.click(within(dialog).getByRole('gridcell', { name: /zondag 20 december 2026/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(where()).toContain('date=2026-12-20');
    expect(await screen.findByRole('button', { name: /zondag 20 december/i })).toHaveFocus();
  });

  it('opens a week with a click on its number in the week view', async () => {
    plannerApi();
    renderApp(planner, { path: '/planning?view=week&date=2026-12-15' });
    await userEvent.click(await screen.findByRole('button', { name: /Week 51 ·/ }));
    const dialog = screen.getByRole('dialog');
    // The whole chosen week is marked.
    for (const d of [14, 16, 20]) expect(within(dialog).getByRole('gridcell', { name: new RegExp(`${d} december 2026`) })).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).getByRole('gridcell', { name: /21 december 2026/ })).toHaveAttribute('aria-selected', 'false');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Week 52' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(where()).toContain('date=2026-12-21');
    expect(where()).toContain('view=week');
    expect(await screen.findByRole('button', { name: /Week 52 ·/ })).toBeInTheDocument();
  });

  it('closes with Esc, and with a click outside', async () => {
    plannerApi();
    renderApp(planner, { path: '/planning?date=2026-12-15' });
    const label = await screen.findByRole('button', { name: /dinsdag 15 december/i });
    await userEvent.click(label);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(label).toHaveFocus();
    expect(where()).toBe('?date=2026-12-15');

    await userEvent.click(label);
    await userEvent.click(screen.getByRole('heading', { name: 'Planning' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows a dot for the days with a plan: full when published, open for a draft', async () => {
    const calls = fakeApi({
      'GET /api/auth/me': [401, {}],
      'GET /api/config': [200, { lists: {}, settings: {} }],
      'GET /api/planning/changes': [200, []],
      'GET /api/users': [200, []],
      'GET /api/day-plans': [
        200,
        [
          { id: 'p1', date: '2026-12-15', status: 'DRAFT', installerId: 'i1', installerName: 'An', licensePlate: '1', totalDriveSeconds: null, totalDistanceMeters: null, stops: [] },
          { id: 'p2', date: '2026-12-17', status: 'PUBLISHED', installerId: 'i1', installerName: 'An', licensePlate: '1', totalDriveSeconds: null, totalDistanceMeters: null, stops: [] },
        ],
      ],
      'GET /api/jobs': [200, { items: [], nextCursor: null }],
      'GET /api/items': [200, []],
    });
    renderApp(<DatePicker value="2026-12-15" onPick={() => {}} showPlans>Datum</DatePicker>);
    await userEvent.click(screen.getByRole('button', { name: 'Datum' }));
    expect(await screen.findByRole('gridcell', { name: /15 december 2026, planning in concept/ })).toBeInTheDocument();
    expect(screen.getByRole('gridcell', { name: /17 december 2026, planning gepubliceerd/ })).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/api/day-plans')).toBe(true);
  });
});

describe('the calendar', () => {
  it('starts the week on Monday, with the ISO week numbers around the turn of the year', () => {
    const weeks = monthWeeks('2027-01-01');
    expect(weeks[0]).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    expect(weeks[1][0]).toBe('2027-01-04');
  });

  it('shows week 53 for 28/12/2026–3/1/2027 and week 1 after it, in either month', async () => {
    fakeApi({ 'GET /api/auth/me': [401, {}] });
    renderApp(<DatePicker value="2026-12-30" onPick={() => {}}>Datum</DatePicker>);
    await userEvent.click(screen.getByRole('button', { name: 'Datum' }));
    const grid = screen.getByRole('grid');
    const headers = within(grid).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers[1]).toMatch(/^ma/i);
    expect(headers[7]).toMatch(/^zo/i);
    const rows = () => within(screen.getByRole('grid')).getAllByRole('rowheader').map((h) => h.textContent);
    expect(rows()).toEqual(['49', '50', '51', '52', '53']);

    await userEvent.click(screen.getByRole('button', { name: 'Volgende maand' }));
    expect(screen.getByRole('dialog', { name: /januari 2027/i })).toBeInTheDocument();
    expect(rows()).toEqual(['53', '1', '2', '3', '4']);
  });

  it('moves with the keyboard and picks with Enter', async () => {
    fakeApi({ 'GET /api/auth/me': [401, {}] });
    function Harness() {
      const [value, setValue] = useState('2026-12-30');
      return (
        <>
          <DatePicker value={value} onPick={setValue}>Datum</DatePicker>
          <output data-testid="value">{value}</output>
        </>
      );
    }
    renderApp(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Datum' }));
    expect(screen.getByRole('gridcell', { name: /30 december 2026/ })).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowDown}');
    expect(screen.getByRole('gridcell', { name: /\b8 januari 2027/ })).toHaveFocus();
    expect(screen.getByRole('dialog', { name: /januari 2027/i })).toBeInTheDocument();
    await userEvent.keyboard('{PageDown}');
    expect(screen.getByRole('gridcell', { name: /\b8 februari 2027/ })).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('value')).toHaveTextContent('2027-02-01');
  });

  it('marks today and picks it with "Vandaag"', async () => {
    fakeApi({ 'GET /api/auth/me': [401, {}] });
    const onPick = vi.fn();
    renderApp(<DatePicker value={today()} onPick={onPick}>Datum</DatePicker>);
    await userEvent.click(screen.getByRole('button', { name: 'Datum' }));
    expect(document.querySelector('[aria-current="date"]')).toHaveAttribute('data-date', today());
    await userEvent.click(screen.getByRole('button', { name: 'Volgende maand' }));
    await userEvent.click(screen.getByRole('button', { name: 'Vandaag' }));
    expect(onPick).toHaveBeenCalledWith(today());
  });
});
