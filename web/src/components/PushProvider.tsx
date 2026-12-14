import type { ReactNode } from 'react';
import { PushContext, usePushState } from '../push';

/**
 * Holds push on this device once for the signed-in pages, so the 🔔 button and the card on
 * "My day" show the same state and the device tells the server only once per visit.
 */
export function PushProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const push = usePushState(enabled);
  return <PushContext.Provider value={push}>{children}</PushContext.Provider>;
}
