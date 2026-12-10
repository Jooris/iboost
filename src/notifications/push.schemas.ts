import { z } from 'zod';

const endpoint = z.url({ protocol: /^https$/ }).max(2048);

/** A browser's PushSubscription, as `subscription.toJSON()` gives it. */
export const pushSubscriptionSchema = z.object({
  endpoint,
  expirationTime: z.number().nullish(),
  keys: z.object({ p256dh: z.string().min(1).max(256), auth: z.string().min(1).max(256) }),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export const pushUnsubscribeSchema = z.object({ endpoint });
export type PushUnsubscribe = z.infer<typeof pushUnsubscribeSchema>;
