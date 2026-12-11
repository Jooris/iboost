import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { LogEntry } from '../api/types';
import { CommentsLog } from '../components/CommentsLog';
import { fakeApi, renderApp } from './render';

const labels = (nl: string) => ({ nl, fr: nl, en: nl });
const row = (id: string, code: string, nl: string) => ({ id, code, label: labels(nl), sortOrder: 10, active: true });
const config = { lists: { 'job-statuses': [row('st-req', 'REQUESTED', 'Aangevraagd')], 'job-types': [row('jt', 'INSTALL', 'Plaatsen')] }, settings: {} };
const step: LogEntry = { kind: 'STATUS', id: 'h1', jobId: 'j1', jobTypeId: 'jt', fromStatusId: null, toStatusId: 'st-req', changedById: 'a', changedByName: 'Ann Agent', automatic: false, comment: null, createdAt: '2026-12-10T08:00:00Z' };
const comment: LogEntry = { kind: 'COMMENT', id: 'c1', jobId: null, jobTypeId: null, authorId: 'p', authorName: 'Piet Planner', body: 'Grote klant', createdAt: '2026-12-10T09:00:00Z' };

describe('ImmoBoost comments', () => {
  it('shows the full log and adds a comment about one job of the project', async () => {
    const calls = fakeApi({
      'GET /api/auth/me': [401, {}],
      'GET /api/config': [200, config],
      'GET /api/projects/pr1/log': [200, [step, comment]],
      'POST /api/projects/pr1/comments': [201, [step, comment, { ...comment, id: 'c2', jobId: 'j1', jobTypeId: 'jt', body: 'Bel eerst' }]],
    });
    renderApp(<CommentsLog target={{ kind: 'project', id: 'pr1' }} jobs={[{ id: 'j1', name: 'Plaatsen · Werfbord' }]} />);
    const items = await screen.findAllByRole('listitem');
    expect(within(items[0]).getByText(/Ann Agent/)).toBeInTheDocument();
    expect(within(items[0]).getByRole('link', { name: 'Plaatsen · Werfbord' })).toHaveAttribute('href', '/jobs/j1');
    expect(within(items[1]).getByText('Grote klant')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Over'), 'j1');
    await userEvent.type(screen.getByLabelText('Nieuwe opmerking'), 'Bel eerst');
    await userEvent.click(screen.getByRole('button', { name: 'Opmerking toevoegen' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ body: 'Bel eerst', jobId: 'j1' }));
    expect(await screen.findByText('Bel eerst')).toBeInTheDocument();
    expect(screen.getByLabelText('Nieuwe opmerking')).toHaveValue('');
  });
});
