import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DrizzleModule } from '@nestjs/drizzle';
import { drizzle } from 'drizzle-orm/node-postgres';
import { relations } from './relations.js';

/**
 * Registers the PostgreSQL connection. Migrations are not run at startup: run
 * `npm run db:migrate` as a release step (several instances may start at once).
 */
@Module({
  imports: [
    DrizzleModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        db: drizzle({ connection: config.getOrThrow<string>('DATABASE_URL'), relations }),
      }),
    }),
  ],
})
export class DbModule {}
