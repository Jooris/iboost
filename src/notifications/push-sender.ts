import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as webPush from 'web-push';

/** What a notification shows; the service worker (web/public/push-sw.js) reads this shape. */
export interface PushMessage {
  title: string;
  body: string;
  /** A newer notification with the same tag replaces the older one on the device. */
  tag: string;
  data: { url: string };
}

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Delivered, or the push service says the subscription is gone for good (404/410): remove it. */
export type PushOutcome = 'sent' | 'gone';

/**
 * Sends Web Push messages with the VAPID key pair from the environment (VAPID_PUBLIC_KEY,
 * VAPID_PRIVATE_KEY, VAPID_SUBJECT). Without a valid pair the app runs without push: `publicKey`
 * is null, nothing is sent, and the log says so once at start-up.
 */
@Injectable()
export class PushSender {
  private readonly logger = new Logger('Push');
  readonly publicKey: string | null = null;
  private readonly vapid: { subject: string; publicKey: string; privateKey: string } | null = null;

  constructor(config: ConfigService) {
    const publicKey = config.get<string>('VAPID_PUBLIC_KEY');
    const privateKey = config.get<string>('VAPID_PRIVATE_KEY');
    const subject = config.get<string>('VAPID_SUBJECT');
    if (!publicKey || !privateKey || !subject) {
      this.logger.warn('VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY or VAPID_SUBJECT is not set: no push notifications');
      return;
    }
    try {
      // Checks the keys and the subject (mailto: or https:) once, rather than on every send.
      webPush.setVapidDetails(subject, publicKey, privateKey);
    } catch (error) {
      this.logger.error(`The VAPID settings are invalid: no push notifications (${(error as Error).message})`);
      return;
    }
    this.publicKey = publicKey;
    this.vapid = { subject, publicKey, privateKey };
  }

  get enabled(): boolean {
    return this.vapid !== null;
  }

  /** Throws on any other failure (network, push service error). */
  async send(target: PushTarget, message: PushMessage): Promise<PushOutcome> {
    if (!this.vapid) throw new Error('Push is not configured');
    try {
      await webPush.sendNotification({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } }, JSON.stringify(message), {
        vapidDetails: this.vapid,
        // A plan change is stale after a day; the push service may drop it then.
        TTL: 24 * 60 * 60,
        urgency: 'high',
        timeout: 10_000,
      });
      return 'sent';
    } catch (error) {
      if (error instanceof webPush.WebPushError && (error.statusCode === 404 || error.statusCode === 410)) return 'gone';
      throw error;
    }
  }
}
