import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module.js';
import { PlanPushNotifier } from './plan-push.notifier.js';
import { PushSender } from './push-sender.js';
import { PushSubscriptionsService } from './push-subscriptions.service.js';
import { PushController } from './push.controller.js';
import { PushPolicy } from './push.policy.js';

/** Push notifications to the users' devices (Web Push); for now: the installer's plan changed. */
@Module({
  imports: [SettingsModule],
  controllers: [PushController],
  providers: [PushSender, PushSubscriptionsService, PlanPushNotifier, PushPolicy],
})
export class NotificationsModule {}
