import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { Database, Tx } from '../db/database.js';
import { publicHolidays, settings } from '../db/schema.js';
import type { WorkCalendar } from '../workflow/working-days.js';
import { SETTING_DEFINITIONS, type SettingKey, type SettingValue } from './setting-definitions.js';

@Injectable()
export class SettingsService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async get<K extends SettingKey>(key: K, db: Database | Tx = this.db): Promise<SettingValue<K>> {
    const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key));
    if (!row) throw new Error(`Setting "${key}" is missing: run npm run db:seed`);
    return SETTING_DEFINITIONS[key].schema.parse(row.value) as SettingValue<K>;
  }

  /** Working weekdays, public holidays and time zone, as configured. */
  async workCalendar(db: Database | Tx = this.db): Promise<WorkCalendar> {
    const [timeZone, workingWeekdays, holidays] = await Promise.all([
      this.get('timeZone', db),
      this.get('workingWeekdays', db),
      db.select({ date: publicHolidays.date }).from(publicHolidays),
    ]);
    return { timeZone, workingWeekdays, holidays: new Set(holidays.map((h) => h.date)) };
  }
}
