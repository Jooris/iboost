import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { DayPlan } from '../api/types';
import { MyDayPage } from '../pages/MyDayPage';
import { fakeApi, renderApp } from './render';

const installer = { id: 'inst1', email: 'jo@immoboost.be', firstName: 'Jo', lastName: 'Plaatser', role: 'INSTALLER', locale: 'nl', immoCompanyId: null };
const config = { lists: {}, settings: {} };
const plan = (date: string): DayPlan => ({
  id: `p-${date}`,
  date,
  status: 'PUBLISHED',
  installerId: 'inst1',
  installerName: 'Jo Plaatser',
  licensePlate: '1-ABC-123',
  totalDriveSeconds: 0,
  totalDistanceMeters: 0,
  breaks: [],
  stops: [],
});

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.search}</output>;
}
const where = () => screen.getByTestId('where').textContent ?? '';

const myDay = (path: string) => {
  fakeApi({
    'GET /api/auth/me': [200, installer],
    'GET /api/config': [200, config],
    // The installer's own published plans: one on 12 March.
    'GET /api/day-plans': [200, [plan('2027-03-12')]],
    'GET /api/push/public-key': [200, { publicKey: null }],
  });
  renderApp(
    <>
      <MyDayPage />
      <Where />
    </>,
    { path },
  );
};

describe('my day: the day opens a calendar', () => {
  it('opens the calendar with a tap on the day, with a dot on the days with work', async () => {
    myDay('/my-day?date=2027-03-10');
    const title = await screen.findByRole('button', { name: /woensdag 10 maart.*kies een dag/i });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // The arrows stay.
    expect(screen.getByRole('button', { name: 'Vorige dag' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Volgende dag' })).toBeInTheDocument();

    await userEvent.click(title);
    const dialog = screen.getByRole('dialog', { name: /maart 2027/i });
    expect(within(dialog).getByRole('gridcell', { name: /woensdag 10 maart 2027/i })).toHaveAttribute('aria-selected', 'true');
    expect(await within(dialog).findByRole('gridcell', { name: /vrijdag 12 maart 2027, planning gepubliceerd/i })).toBeInTheDocument();
  });

  it('puts the chosen day in the address', async () => {
    myDay('/my-day?date=2027-03-10');
    await userEvent.click(await screen.findByRole('button', { name: /kies een dag/i }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('gridcell', { name: /zaterdag 20 maart 2027/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(where()).toBe('?date=2027-03-20');
    expect(await screen.findByRole('button', { name: /zaterdag 20 maart.*kies een dag/i })).toBeInTheDocument();
  });

  it('takes the date out of the address when today is chosen', async () => {
    myDay('/my-day?date=2027-03-10');
    await userEvent.click(await screen.findByRole('button', { name: /kies een dag/i }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Vandaag' }));
    expect(where()).toBe('');
    expect(await screen.findByText(/^Vandaag ·/)).toBeInTheDocument();
  });
});
