import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { useAuth } from '../auth/auth-context';
import { CallButtons, PhoneDialog } from '../components/Contacts';
import { telHref } from '../components/phone';
import { fakeApi, renderApp } from './render';

const agent = { id: 'a1', email: 'an@immo.be', firstName: 'An', lastName: 'Agent', role: 'IMMO_AGENT', locale: 'nl', immoCompanyId: 'c1', phone: null };

function WhenSignedIn() {
  return useAuth().user ? <PhoneDialog onClose={() => {}} /> : null;
}

describe('phone numbers and call buttons', () => {
  it('calls the installer and the planner, by a tel: link', async () => {
    fakeApi({ 'GET /api/auth/me': [401, {}], 'GET /api/config': [200, { lists: {}, settings: {} }] });
    renderApp(
      <CallButtons
        contacts={[
          { role: 'INSTALLER', userId: 'i1', name: 'Jo Plaatser', phone: '+32 470 11 22 33', jobId: 'j1' },
          { role: 'PLANNER', userId: 'p1', name: 'Piet Planner', phone: '09 123 45 67', jobId: null },
        ]}
      />,
    );
    expect(await screen.findByRole('link', { name: /Bel Jo Plaatser/ })).toHaveAttribute('href', 'tel:+32470112233');
    expect(screen.getByRole('link', { name: /Bel Piet Planner.*planning ImmoBoost/ })).toHaveAttribute('href', 'tel:091234567');
    expect(telHref('0470/12.34.56')).toBe('tel:0470123456');
  });

  it('lets a user save their own phone number', async () => {
    const calls = fakeApi({ 'GET /api/auth/me': [200, agent], 'GET /api/config': [200, { lists: {}, settings: {} }], 'PATCH /api/users/me': [200, { ...agent, phone: '0470 12 34 56' }] });
    renderApp(<WhenSignedIn />);
    await userEvent.type(await screen.findByLabelText('Telefoon'), '0470 12 34 56');
    await userEvent.click(screen.getByRole('button', { name: 'Opslaan' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ phone: '0470 12 34 56' }));
  });
});
