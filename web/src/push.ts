import { useMutation, useQuery } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState } from 'react';
import { api, ApiError } from './api/client';

/**
 * What this device can do with push notifications:
 * - `ios-install`: an iPhone or iPad with the app in Safari; only the app on the home screen gets notifications;
 * - `unsupported`: the browser has no Web Push (or no service worker, as in development);
 * - `supported`: it can, once the user allows it.
 */
export type PushSupport = 'supported' | 'unsupported' | 'ios-install';

export function pushSupport(): PushSupport {
  const ua = navigator.userAgent;
  // iPadOS presents itself as a Mac; a Mac has no touch screen.
  const apple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true;
  if (apple && !standalone) return 'ios-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  return 'supported';
}

/**
 * The service worker the PWA plugin registers when the page has loaded; undefined when there is
 * none after a few seconds (in development there never is).
 */
const registration = () =>
  Promise.race([navigator.serviceWorker.ready, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 5000))]);

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await registration();
  return reg ? reg.pushManager.getSubscription() : null;
}

/** The VAPID public key (base64url) as the bytes PushManager.subscribe wants. */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** Where this device stands, for the card on "My day". `hidden`: the server has no push, or it isn't known yet. */
export type PushState = 'hidden' | 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on';

/**
 * Push notifications for the signed-in user on this device: the state, and turning them on and
 * off. Turning on asks the browser's permission, so call `enable` straight from a click (iOS
 * only asks then). A device that is on tells the server again on every visit, so the server
 * keeps it after a reinstall or when someone else signed in on it.
 *
 * The layout holds it once (`PushProvider`), for the 🔔 button and the card on "My day" alike;
 * read it with `usePush`. `enabled`: false for whom push means nothing, who then sees nothing.
 */
export function usePushState(enabled = true) {
  const key = useQuery({
    queryKey: ['push', 'public-key'],
    queryFn: () => api.get<{ publicKey: string | null }>('/push/public-key'),
    staleTime: Infinity,
    enabled,
  });
  const publicKey = key.data?.publicKey ?? null;
  const [support] = useState(pushSupport);
  const [status, setStatus] = useState<'checking' | 'unsupported' | 'denied' | 'off' | 'on'>('checking');

  useEffect(() => {
    if (!publicKey || support !== 'supported') return;
    let cancelled = false;
    void (async () => {
      const reg = await registration();
      if (cancelled) return;
      if (!reg) {
        setStatus('unsupported');
        return;
      }
      const subscription = Notification.permission === 'granted' ? await currentSubscription().catch(() => null) : null;
      if (cancelled) return;
      setStatus(Notification.permission === 'denied' ? 'denied' : subscription ? 'on' : 'off');
      if (subscription) await api.post('/push/subscriptions', subscription.toJSON()).catch(() => undefined);
    })();
    return () => {
      cancelled = true;
    };
  }, [publicKey, support]);

  const enable = useMutation({
    mutationFn: async (permission: Promise<NotificationPermission>) => {
      const answer = await permission;
      if (answer !== 'granted') return answer === 'denied' ? 'denied' : 'off';
      const reg = await registration();
      if (!reg) throw new Error('No service worker');
      const subscription = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey!) }));
      await api.post('/push/subscriptions', subscription.toJSON());
      return 'on';
    },
    onSuccess: (next) => setStatus(next),
  });

  const disable = useMutation({
    mutationFn: async () => {
      const subscription = await currentSubscription();
      if (subscription) {
        // Gone on the server already is fine: the point is that it's gone.
        await api.delete('/push/subscriptions', { endpoint: subscription.endpoint }).catch((error: unknown) => {
          if (!(error instanceof ApiError && error.status === 404)) throw error;
        });
        await subscription.unsubscribe();
      }
    },
    onSuccess: () => setStatus('off'),
  });

  const state: PushState = !publicKey ? 'hidden' : support !== 'supported' ? support : status === 'checking' ? 'hidden' : status;
  return {
    state,
    /** Never set on this device: off, and the browser has never asked. */
    fresh: state === 'off' && Notification.permission === 'default',
    /** Asks permission now (from the click), then subscribes. */
    enable: () => enable.mutate(Notification.requestPermission()),
    disable: () => disable.mutate(),
    busy: enable.isPending || disable.isPending,
    error: enable.error ?? disable.error,
  };
}

export type Push = ReturnType<typeof usePushState>;

const nothing = () => undefined;
const HIDDEN: Push = { state: 'hidden', fresh: false, enable: nothing, disable: nothing, busy: false, error: null };

export const PushContext = createContext<Push | null>(null);

/** Push on this device, as the layout's `PushProvider` holds it; hidden outside one. */
export function usePush(): Push {
  return useContext(PushContext) ?? HIDDEN;
}
