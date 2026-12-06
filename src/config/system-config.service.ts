import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc, eq } from 'drizzle-orm';
import { validate } from '../common/validate.js';
import type { Database } from '../db/database.js';
import { jobStatusTransitions, publicHolidays, settings } from '../db/schema.js';
import { SETTING_DEFINITIONS, type SettingKey } from '../settings/setting-definitions.js';
import type { HolidayInput, TransitionInput, TransitionUpdate } from './config.schemas.js';

/** Status transitions, public holidays and settings. */
@Injectable()
export class SystemConfigService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  transitions() {
    return this.db.select().from(jobStatusTransitions);
  }

  async createTransition(input: TransitionInput) {
    const [row] = await this.db.insert(jobStatusTransitions).values(input).returning();
    return row;
  }

  async updateTransition(id: string, input: TransitionUpdate) {
    const [row] = await this.db.update(jobStatusTransitions).set(input).where(eq(jobStatusTransitions.id, id)).returning();
    if (!row) throw new NotFoundException('Transition not found');
    return row;
  }

  async deleteTransition(id: string): Promise<void> {
    const deleted = await this.db.delete(jobStatusTransitions).where(eq(jobStatusTransitions.id, id)).returning();
    if (deleted.length === 0) throw new NotFoundException('Transition not found');
  }

  holidays() {
    return this.db.select().from(publicHolidays).orderBy(asc(publicHolidays.date));
  }

  async putHoliday(date: string, input: HolidayInput) {
    const [row] = await this.db
      .insert(publicHolidays)
      .values({ date, label: input.label })
      .onConflictDoUpdate({ target: publicHolidays.date, set: { label: input.label } })
      .returning();
    return row;
  }

  async deleteHoliday(date: string): Promise<void> {
    const deleted = await this.db.delete(publicHolidays).where(eq(publicHolidays.date, date)).returning();
    if (deleted.length === 0) throw new NotFoundException('Holiday not found');
  }

  async settings(): Promise<Record<string, unknown>> {
    const rows = await this.db.select().from(settings);
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }

  async putSetting(key: string, value: unknown) {
    if (!(key in SETTING_DEFINITIONS)) throw new NotFoundException('Unknown setting');
    const parsed = validate(SETTING_DEFINITIONS[key as SettingKey].schema, value);
    await this.db
      .insert(settings)
      .values({ key, value: parsed })
      .onConflictDoUpdate({ target: settings.key, set: { value: parsed } });
    return { key, value: parsed };
  }
}
