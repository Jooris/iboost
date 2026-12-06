import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, gte } from 'drizzle-orm';
import type { Actor } from '../auth/actor.js';
import type { Database, Tx } from '../db/database.js';
import { absences, users, workSchedules } from '../db/schema.js';
import type { AbsenceInput, WorkScheduleInput } from './planning.schemas.js';

/** Installers' weekly working hours and days off: the planner's availability. */
@Injectable()
export class InstallerScheduleService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async schedule(actor: Actor, installerId: string) {
    await this.installer(this.db, actor, installerId);
    const rows = await this.db
      .select({ weekday: workSchedules.weekday, startTime: workSchedules.startTime, endTime: workSchedules.endTime })
      .from(workSchedules)
      .where(eq(workSchedules.installerId, installerId))
      .orderBy(asc(workSchedules.weekday), asc(workSchedules.startTime));
    return rows.map((r) => ({ weekday: r.weekday, startTime: r.startTime.slice(0, 5), endTime: r.endTime.slice(0, 5) }));
  }

  /** Replaces the weekly schedule. An empty one means: the default hours on working weekdays. */
  async replaceSchedule(actor: Actor, installerId: string, rows: WorkScheduleInput) {
    await this.db.transaction(async (tx) => {
      await this.installer(tx, actor, installerId);
      await tx.delete(workSchedules).where(eq(workSchedules.installerId, installerId));
      if (rows.length > 0) await tx.insert(workSchedules).values(rows.map((r) => ({ ...r, installerId })));
    });
    return this.schedule(actor, installerId);
  }

  async absences(actor: Actor, installerId: string, from?: string) {
    await this.installer(this.db, actor, installerId);
    return this.db
      .select({ id: absences.id, startDate: absences.startDate, endDate: absences.endDate, reason: absences.reason })
      .from(absences)
      .where(and(eq(absences.installerId, installerId), from ? gte(absences.endDate, from) : undefined))
      .orderBy(asc(absences.startDate));
  }

  async addAbsence(actor: Actor, installerId: string, input: AbsenceInput) {
    await this.installer(this.db, actor, installerId);
    const [row] = await this.db
      .insert(absences)
      .values({ installerId, startDate: input.startDate, endDate: input.endDate, reason: input.reason ?? null })
      .returning({ id: absences.id, startDate: absences.startDate, endDate: absences.endDate, reason: absences.reason });
    return row;
  }

  async removeAbsence(actor: Actor, installerId: string, absenceId: string) {
    await this.installer(this.db, actor, installerId);
    const deleted = await this.db
      .delete(absences)
      .where(and(eq(absences.id, absenceId), eq(absences.installerId, installerId)))
      .returning({ id: absences.id });
    if (deleted.length === 0) throw new NotFoundException('Absence not found');
  }

  /** The installer, if the actor may see them: office staff, or installers themselves. */
  private async installer(db: Database | Tx, actor: Actor, installerId: string) {
    const [row] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, installerId), eq(users.role, 'INSTALLER')));
    if (!row || (actor.role === 'INSTALLER' && actor.id !== installerId)) throw new NotFoundException('Installer not found');
    return row;
  }
}
