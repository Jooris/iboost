import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { JobEventLog } from '../components/JobEventLog';
import { fakeApi, renderApp } from './render';

const labels = (nl: string) => ({ nl, fr: nl, en: nl });
const row = (id: string, code: string, nl: string) => ({ id, code, label: labels(nl), sortOrder: 10, active: true });
const config = { lists: { 'job-statuses': [row('st-progress', 'IN_PROGRESS', 'Bezig'), row('st-done', 'FINISHED', 'Uitgevoerd'), row('st-ok', 'APPROVED', 'Goedgekeurd')] }, settings: {} };

describe('job event log', () => {
  it('shows who did each step, with the remark and the photos of that step', async () => {
    fakeApi({ 'GET /api/auth/me': [401, {}], 'GET /api/config': [200, config] });
    const job = {
      statusId: 'st-ok',
      history: [
        { id: 'h1', fromStatusId: null, toStatusId: 'st-progress', changedById: 'u1', changedByName: 'Jo Plaatser', automatic: false, comment: null, createdAt: '2026-12-10T08:00:00Z' },
        { id: 'h2', fromStatusId: 'st-progress', toStatusId: 'st-done', changedById: 'u1', changedByName: 'Jo Plaatser', automatic: false, comment: 'Paal stond scheef', createdAt: '2026-12-10T09:00:00Z' },
        { id: 'h3', fromStatusId: 'st-done', toStatusId: 'st-ok', changedById: null, changedByName: null, automatic: true, comment: null, createdAt: '2026-12-17T09:00:00Z' },
      ],
      photos: [{ id: 'f1', url: '/api/jobs/j1/photos/f1', contentType: 'image/jpeg', takenAt: '2026-12-10T08:30:00Z', createdAt: '2026-12-10T08:30:00Z', uploadedById: 'u1', uploadedByName: 'Jo Plaatser' }],
    };
    renderApp(<JobEventLog job={job} />);
    const steps = await screen.findAllByRole('listitem');
    // Newest first: approved automatically by the app, then finished by Jo with the remark.
    expect(within(steps[0]).getByText('ImmoBoost-app')).toBeInTheDocument();
    expect(within(steps[0]).getByText(/automatisch/)).toBeInTheDocument();
    expect(within(steps[1]).getByText('Jo Plaatser')).toBeInTheDocument();
    expect(within(steps[1]).getByText('“Paal stond scheef”')).toBeInTheDocument();
    // The photo was taken while the job was in progress: under that step, with who took it.
    expect(within(steps[2]).getByRole('img')).toHaveAttribute('src', '/api/jobs/j1/photos/f1');
    expect(within(steps[2]).getByText(/· Jo Plaatser/)).toBeInTheDocument();
  });
});
