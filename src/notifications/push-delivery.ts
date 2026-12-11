import type { Logger } from '@nestjs/common';
import type { PushMessage, PushSender, PushTarget } from './push-sender.js';
import type { PushSubscriptionsService } from './push-subscriptions.service.js';

/**
 * Sends the messages to each device; forgets devices the push service says are gone and notes
 * when the others were last used. A failure is logged, never thrown.
 */
export async function deliver(
  sender: PushSender,
  subscriptions: PushSubscriptionsService,
  logger: Logger,
  targets: (PushTarget & { id: string })[],
  messages: PushMessage[],
): Promise<void> {
  const gone = new Set<string>();
  const used = new Set<string>();
  for (const message of messages) {
    await Promise.all(
      targets
        .filter((target) => !gone.has(target.id))
        .map(async (target) => {
          try {
            const outcome = await sender.send(target, message);
            (outcome === 'gone' ? gone : used).add(target.id);
          } catch (error) {
            logger.warn(`Push to ${new URL(target.endpoint).host} failed: ${(error as Error).message}`);
          }
        }),
    );
  }
  await subscriptions.remove([...gone]);
  await subscriptions.markUsed([...used].filter((id) => !gone.has(id)));
}
