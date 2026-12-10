import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { useAuth } from '../auth/auth-context';
import { adminSectionsFor } from '../pages/admin/admin-shared';
import { TestDataAdmin } from '../pages/admin/TestDataAdmin';
import { fakeApi, renderApp } from './render';

const admin = { id: 'me', email: 'me@immoboost.be', firstName: 'Sam', lastName: 'Admin', role: 'ADMIN', locale: 'nl', immoCompanyId: null };
const company = { id: 'c1', name: 'Immo Zuid', active: true, street: 'Meir', houseNumber: '1', box: null, postalCode: '2000', city: 'Antwerpen', country: 'BE' };

describe('test data (temporary)', () => {
  it('is in the admin menu only when switched on', () => {
    expect(adminSectionsFor('ADMIN').map((s) => s.path)).not.toContain('test-data');
    expect(adminSectionsFor('ADMIN', { testData: true }).map((s) => s.path)).toContain('test-data');
    expect(adminSectionsFor('PLANNER', { testData: true }).map((s) => s.path)).not.toContain('test-data');
  });

  it('says so when switched off', async () => {
    fakeApi({ 'GET /api/auth/me': [200, admin], 'GET /api/test-data': [200, { enabled: false }], 'GET /api/immo-companies': [200, [company]] });
    renderApp(<SignedIn><TestDataAdmin /></SignedIn>, { path: '/admin/test-data' });
    expect(await screen.findByText('Testdata staat uit (TEST_DATA_ENABLED).')).toBeInTheDocument();
  });

  it('generates projects for the chosen company', async () => {
    const calls = fakeApi({
      'GET /api/auth/me': [200, admin],
      'GET /api/test-data': [200, { enabled: true }],
      'GET /api/immo-companies': [200, [company]],
      'POST /api/test-data/projects': [201, { projects: 5, advertisements: 9, projectIds: [] }],
    });
    renderApp(<SignedIn><TestDataAdmin /></SignedIn>, { path: '/admin/test-data' });
    const count = await screen.findByLabelText('Aantal projecten');
    await userEvent.clear(count);
    await userEvent.type(count, '5');
    await userEvent.selectOptions(screen.getByLabelText('Immokantoor'), 'Immo Zuid');
    await userEvent.click(screen.getByRole('button', { name: 'Genereren' }));
    expect(await screen.findByRole('status')).toHaveTextContent('5 projecten met 9 publiciteiten aangemaakt.');
    expect(calls.find((c) => c.path === '/api/test-data/projects')?.body).toEqual({ projects: 5, immoCompanyId: 'c1' });
  });
});

/** As RequireAuth in the app: the page only renders once the signed-in user is known. */
function SignedIn({ children }: { children: ReactNode }) {
  return useAuth().user ? children : null;
}
