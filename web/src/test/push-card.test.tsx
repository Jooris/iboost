import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { PushCard } from '../components/PushCard';
import { PushProvider } from '../components/PushProvider';
import { fakeApi, renderApp } from './render';

const installer = { id: 'inst1', email: 'jo@immoboost.be', firstName: 'Jo', lastName: 'Plaatser', role: 'INSTALLER', locale: 'nl', immoCompanyId: null };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

/** Sets a navigator property for one test (they live on the prototype, so deleting restores them). */
function setNavigator(name: string, value: unknown) {
  Object.defineProperty(navigator, name, { value, configurable: true });
}

/** A browser with Web Push: the given permission, and a subscription if there is one already. */
function browserWithPush(permission: NotificationPermission, existing: boolean) {
  const subscription = {
    endpoint: 'https://push.example.test/send/jo',
    toJSON: () => ({ endpoint: 'https://push.example.test/send/jo', expirationTime: null, keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: vi.fn(() => Promise.resolve(true)),
  };
  let current = existing ? subscription : null;
  const pushManager = {
    getSubscription: () => Promise.resolve(current),
    subscribe: vi.fn(() => {
      current = subscription;
      return Promise.resolve(subscription);
    }),
  };
  const notification = { permission, requestPermission: vi.fn(() => Promise.resolve<NotificationPermission>('granted')) };
  setNavigator('userAgent', ANDROID);
  setNavigator('serviceWorker', { ready: Promise.resolve({ pushManager }) });
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', notification);
  return { subscription, pushManager, notification };
}

const api = (publicKey: string | null = 'BKey') => {
  const routes = {
    'GET /api/auth/me': [200, installer] as [number, unknown],
    'GET /api/push/public-key': [200, { publicKey }] as [number, unknown],
    'POST /api/push/subscriptions': [204, null] as [number, unknown],
    'DELETE /api/push/subscriptions': [204, null] as [number, unknown],
  };
  return fakeApi(routes);
};

/** As in the app, where the layout holds push for the page. */
const withPush = (ui: ReactNode) => <PushProvider enabled>{ui}</PushProvider>;

afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
  for (const name of ['userAgent', 'serviceWorker', 'standalone']) delete (navigator as unknown as Record<string, unknown>)[name];
  vi.unstubAllGlobals();
});

describe('push notification card on "Mijn dag"', () => {
  it('explains in a small line that the browser cannot show notifications', async () => {
    api();
    setNavigator('userAgent', ANDROID);
    renderApp(withPush(<PushCard />));
    expect(await screen.findByText(/Deze browser kan geen meldingen tonen/)).toHaveClass('push-note');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('asks to put the app on the home screen on an iPhone that has it in Safari', async () => {
    api();
    setNavigator('userAgent', IPHONE);
    renderApp(withPush(<PushCard />));
    expect(await screen.findByText(/Zet de app op je beginscherm \(Delen → Zet op beginscherm\) om meldingen te krijgen\./)).toBeInTheDocument();
  });

  it('offers notifications on an iPhone with the app on the home screen', async () => {
    api();
    browserWithPush('default', false);
    setNavigator('userAgent', IPHONE);
    setNavigator('standalone', true);
    renderApp(withPush(<PushCard />));
    expect(await screen.findByRole('button', { name: 'Meldingen aanzetten' })).toBeInTheDocument();
  });

  it('explains how to allow them again when they were refused', async () => {
    api();
    browserWithPush('denied', false);
    renderApp(withPush(<PushCard />));
    expect(await screen.findByText(/Meldingen zijn geblokkeerd voor deze app/)).toHaveClass('push-note');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('asks permission only on a click, then subscribes', async () => {
    const calls = api();
    const { notification, pushManager } = browserWithPush('default', false);
    renderApp(withPush(<PushCard />));
    const button = await screen.findByRole('button', { name: 'Meldingen aanzetten' });
    expect(notification.requestPermission).not.toHaveBeenCalled();

    await userEvent.click(button);
    expect(await screen.findByText(/Meldingen staan aan/)).toBeInTheDocument();
    expect(notification.requestPermission).toHaveBeenCalledOnce();
    expect(pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: expect.any(Uint8Array) });
    expect(calls).toContainEqual(expect.objectContaining({ method: 'POST', path: '/api/push/subscriptions', body: expect.objectContaining({ endpoint: 'https://push.example.test/send/jo' }) }));
  });

  it('shows they are on, and turns them off', async () => {
    const calls = api();
    const { subscription } = browserWithPush('granted', true);
    renderApp(withPush(<PushCard />));
    expect(await screen.findByText(/Meldingen staan aan/)).toBeInTheDocument();
    // The server hears about this device again on every visit.
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST' && c.path === '/api/push/subscriptions')).toHaveLength(1));

    await userEvent.click(screen.getByRole('button', { name: 'Uitzetten' }));
    expect(await screen.findByRole('button', { name: 'Meldingen aanzetten' })).toBeInTheDocument();
    expect(calls).toContainEqual({ method: 'DELETE', path: '/api/push/subscriptions', body: { endpoint: 'https://push.example.test/send/jo' } });
    expect(subscription.unsubscribe).toHaveBeenCalledOnce();
  });

  it('shows nothing when the server has no push', async () => {
    const calls = api(null);
    browserWithPush('default', false);
    const { container } = renderApp(withPush(<PushCard />));
    await waitFor(() => expect(calls.some((c) => c.path === '/api/push/public-key')).toBe(true));
    expect(container).toBeEmptyDOMElement();
  });

  it('puts the card away for a week with "Niet nu", on this device', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-14T08:00:00Z'));
    api();
    browserWithPush('default', false);
    const first = renderApp(withPush(<PushCard />));
    await userEvent.click(await screen.findByRole('button', { name: 'Niet nu' }));
    expect(screen.queryByRole('button', { name: 'Meldingen aanzetten' })).not.toBeInTheDocument();
    first.unmount();

    // Six days later it is still away.
    vi.setSystemTime(new Date('2026-12-20T08:00:00Z'));
    const later = renderApp(withPush(<PushCard />));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('button', { name: 'Meldingen aanzetten' })).not.toBeInTheDocument();
    later.unmount();

    // After seven days it comes back.
    vi.setSystemTime(new Date('2026-12-21T08:00:01Z'));
    renderApp(withPush(<PushCard />));
    expect(await screen.findByRole('button', { name: 'Meldingen aanzetten' })).toBeInTheDocument();
  });
});
