import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TransferCard } from '../components/TransferCard';
import { fakeApi, renderApp } from './render';

const person = (role: string) => ({ id: 'me', email: 'me@immoboost.be', firstName: 'Sam', lastName: 'Admin', role, locale: 'nl', immoCompanyId: null });
const file = () => new File([JSON.stringify({ format: 'immoboost-export', version: 1, section: 'holidays', rows: [] })], 'feestdagen.json', { type: 'application/json' });

afterEach(() => vi.restoreAllMocks());

describe('download and upload', () => {
  it('offers the download and imports an upload only after the check', async () => {
    let posts = 0;
    const calls = fakeApi({
      'GET /api/auth/me': [200, person('ADMIN')],
      'POST /api/transfer/holidays': () => [200, { dryRun: ++posts === 1, created: ['2031-07-21'], updated: ['2031-12-25'], unchanged: 9 }],
    });
    renderApp(<TransferCard section="holidays" />);

    expect(await screen.findByRole('link', { name: 'JSON downloaden' })).toHaveAttribute('href', '/api/transfer/holidays');
    await userEvent.upload(screen.getByLabelText('JSON opladen…'), file());

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('1 nieuw, 1 gewijzigd, 9 al up-to-date.')).toBeInTheDocument();
    expect(within(dialog).getByText('2031-07-21')).toBeInTheDocument();
    expect(posts).toBe(1);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Importeren' }));
    expect(await screen.findByText('Geïmporteerd: 1 nieuw, 1 gewijzigd, 9 al up-to-date.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const uploads = calls.filter((c) => c.method === 'POST');
    expect(uploads).toHaveLength(2);
    expect((uploads[1].body as FormData).get('file')).toBeInstanceOf(File);
  });

  it('shows what is wrong with a file and imports nothing', async () => {
    fakeApi({
      'GET /api/auth/me': [200, person('ADMIN')],
      'POST /api/transfer/holidays': [400, { message: ['Row 2: date: Invalid ISO date'] }],
    });
    renderApp(<TransferCard section="holidays" />);
    await userEvent.upload(await screen.findByLabelText('JSON opladen…'), file());
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Row 2: date: Invalid ISO date')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Importeren' })).toBeDisabled();
  });

  it('is not there for a role that may not use it', async () => {
    fakeApi({ 'GET /api/auth/me': [200, person('PLANNER')] });
    renderApp(
      <>
        <p>geladen</p>
        <TransferCard section="users" />
      </>,
    );
    await screen.findByText('geladen');
    await vi.waitFor(() => expect(screen.queryByText('Laden…')).not.toBeInTheDocument());
    expect(screen.queryByText('Downloaden & opladen')).not.toBeInTheDocument();
  });
});
