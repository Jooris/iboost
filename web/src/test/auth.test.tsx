import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { useAuth } from '../auth/auth-context';
import { SetPasswordPage, SignInPage } from '../pages/AuthPages';
import { fakeApi, renderApp } from './render';

const agent = { id: 'u1', email: 'an@immo.be', firstName: 'An', lastName: 'Peeters', role: 'IMMO_AGENT', locale: 'nl', immoCompanyId: 'c1' };

describe('sign-in', () => {
  it('says so when the password is wrong', async () => {
    fakeApi({ 'GET /api/auth/me': [401, {}], 'POST /api/auth/sign-in': [401, { message: 'Invalid email or password' }] });
    renderApp(<SignInPage />, { path: '/sign-in' });
    await userEvent.type(await screen.findByLabelText('E-mail'), 'an@immo.be');
    await userEvent.type(screen.getByLabelText('Wachtwoord'), 'wrong password');
    await userEvent.click(screen.getByRole('button', { name: 'Aanmelden' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Verkeerd e-mailadres of wachtwoord.');
  });

  it('takes an immo agent to the projects', async () => {
    const calls = fakeApi({ 'GET /api/auth/me': [401, {}], 'POST /api/auth/sign-in': [200, agent] });
    renderApp(<SignInPage />, { path: '/sign-in', routes: [['/projects', <p key="projects">projects page</p>]] });
    await userEvent.type(await screen.findByLabelText('E-mail'), 'an@immo.be');
    await userEvent.type(screen.getByLabelText('Wachtwoord'), 'correct horse battery');
    await userEvent.click(screen.getByRole('button', { name: 'Aanmelden' }));
    expect(await screen.findByText('projects page')).toBeInTheDocument();
    expect(calls.find((c) => c.path === '/api/auth/sign-in')?.body).toEqual({ email: 'an@immo.be', password: 'correct horse battery' });
  });

  it('is signed in on the page it goes to', async () => {
    fakeApi({ 'GET /api/auth/me': [401, {}], 'POST /api/auth/sign-in': [200, agent] });
    renderApp(<SignInPage />, { path: '/sign-in', routes: [['/projects', <SignedInAs key="projects" />]] });
    await userEvent.type(await screen.findByLabelText('E-mail'), 'an@immo.be');
    await userEvent.type(screen.getByLabelText('Wachtwoord'), 'correct horse battery');
    await userEvent.click(screen.getByRole('button', { name: 'Aanmelden' }));
    expect(await screen.findByText('signed in as An')).toBeInTheDocument();
  });
});

/** What a protected page sees of the signed-in user. */
function SignedInAs() {
  const { user } = useAuth();
  return <p>{user ? `signed in as ${user.firstName}` : 'signed out'}</p>;
}

describe('set password', () => {
  it('sends the token from the link with the new password', async () => {
    let signedIn = false;
    const calls = fakeApi({
      'GET /api/auth/me': () => (signedIn ? [200, agent] : [401, {}]),
      'POST /api/auth/password/set': () => ((signedIn = true), [204, null]),
    });
    renderApp(<SetPasswordPage />, { path: '/set-password?token=abc123', routes: [['/', <p key="home">home</p>]] });
    await userEvent.type(await screen.findByLabelText('Nieuw wachtwoord'), 'a long new password');
    await userEvent.type(screen.getByLabelText('Herhaal wachtwoord'), 'a long new password');
    await userEvent.click(screen.getByRole('button', { name: 'Opslaan en aanmelden' }));
    await waitFor(() => expect(screen.getByText('home')).toBeInTheDocument());
    expect(calls.find((c) => c.path === '/api/auth/password/set')?.body).toEqual({ token: 'abc123', password: 'a long new password' });
  });
});
