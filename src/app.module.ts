import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { createObserveModule } from '@nestjs/observe';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { trustedOrigins } from './app.setup.js';
import { AuthModule } from './auth/auth.module.js';
import { BillboardsModule } from './billboards/billboards.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { CommentsModule } from './comments/comments.module.js';
import { CompaniesModule } from './companies/companies.module.js';
import { GeocodingModule } from './geocoding/geocoding.module.js';
import { AppConfigModule } from './config/config.module.js';
import { AppExceptionFilter } from './common/app-exception.filter.js';
import { DbModule } from './db/db.module.js';
import { HealthController } from './health/health.controller.js';
import { mailModule } from './mail.config.js';
import { storageModule } from './storage.config.js';
import { InvoicingModule } from './invoicing/invoicing.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { NightlyModule } from './nightly/nightly.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { PhotosModule } from './photos/photos.module.js';
import { PlanningModule } from './planning/planning.module.js';
import { PricingModule } from './pricing/pricing.module.js';
import { ProjectsModule } from './projects/projects.module.js';
import { StockModule } from './stock/stock.module.js';
import { TestDataModule } from './test-data/test-data.module.js';
import { TransferModule } from './transfer/transfer.module.js';
import { UsersModule } from './users/users.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    // In-process events, e.g. DayPlanChanged for the installer's push notification.
    EventEmitterModule.forRoot(),
    // Generous default per IP; sign-in and password routes are stricter (@Throttle).
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 600 }]),
    DbModule,
    mailModule,
    storageModule,
    // Order matters: authentication's guard sets the user that authorization reads.
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        session: {
          // Installers stay signed in on their phone for a working week without activity.
          absoluteTtl: '30d',
          idleTtl: '7d',
          trustedOrigins: trustedOrigins(),
          metadata: (request) => ({ userAgent: request.headers['user-agent'], ip: request.ip }),
        },
        passwordReset: {
          url: `${config.getOrThrow<string>('APP_URL')}/set-password`,
          ttl: config.get<string>('PASSWORD_LINK_TTL', '72h') as `${number}h`,
        },
      }),
    }),
    AuthorizationModule.forRoot(),
    AuthModule,
    AppConfigModule,
    CompaniesModule,
    GeocodingModule,
    UsersModule,
    JobsModule,
    ProjectsModule,
    CatalogModule,
    BillboardsModule,
    StockModule,
    PlanningModule,
    CommentsModule,
    NotificationsModule,
    PhotosModule,
    PricingModule,
    InvoicingModule,
    TransferModule,
    NightlyModule,
    // TEMPORARY: test data generator, only active with TEST_DATA_ENABLED=true.
    TestDataModule,
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'iboost',
    }),
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    { provide: APP_FILTER, useClass: AppExceptionFilter },
  ],
})
export class AppModule {}
