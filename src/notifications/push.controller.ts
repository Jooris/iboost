import { Body, Controller, Delete, Get, Headers, HttpCode, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';
import { PushSender } from './push-sender.js';
import { PushSubscriptionsService } from './push-subscriptions.service.js';
import { PushPolicy } from './push.policy.js';
import { pushSubscriptionSchema, pushUnsubscribeSchema, type PushSubscriptionInput, type PushUnsubscribe } from './push.schemas.js';

@Controller('push')
export class PushController {
  constructor(
    private readonly sender: PushSender,
    private readonly subscriptions: PushSubscriptionsService,
  ) {}

  /** The VAPID public key the browser subscribes with; null when the server has no push set up. */
  @Get('public-key')
  @Can(PushPolicy, 'manageOwn')
  publicKey() {
    return { publicKey: this.sender.publicKey };
  }

  /** Adds this browser to the signed-in user's devices, or refreshes it. */
  @Post('subscriptions')
  @Can(PushPolicy, 'manageOwn')
  @HttpCode(204)
  subscribe(@CurrentUser() actor: Actor, @Body({ schema: pushSubscriptionSchema }) body: PushSubscriptionInput, @Headers('user-agent') userAgent?: string) {
    return this.subscriptions.subscribe(actor, body, userAgent);
  }

  /** Takes this browser off the signed-in user's devices. */
  @Delete('subscriptions')
  @Can(PushPolicy, 'manageOwn')
  @HttpCode(204)
  unsubscribe(@CurrentUser() actor: Actor, @Body({ schema: pushUnsubscribeSchema }) body: PushUnsubscribe) {
    return this.subscriptions.unsubscribe(actor, body.endpoint);
  }
}
