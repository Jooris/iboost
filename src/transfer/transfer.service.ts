import { BadRequestException, ForbiddenException, HttpException, Injectable } from '@nestjs/common';
import { PasswordResetService, SignInService } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { z } from 'zod';
import type { Actor } from '../auth/actor.js';
import { pgErrorOf } from '../common/app-exception.filter.js';
import { validate } from '../common/validate.js';
import type { Database } from '../db/database.js';
import { StockService } from '../stock/stock.service.js';
import { WorkflowError } from '../workflow/workflow-error.js';
import { Refs } from './refs.js';
import { TRANSFER_SECTIONS, type TransferSectionName } from './sections.js';
import { ImportProblem, type ImportContext, type TransferSection } from './transfer.types.js';

export const TRANSFER_FORMAT = 'immoboost-export';
export const TRANSFER_VERSION = 1;
const MAX_ROWS = 20_000;

const fileSchema = z.object({
  format: z.literal(TRANSFER_FORMAT, 'Not an ImmoBoost export file'),
  version: z.literal(TRANSFER_VERSION, 'Made by another version of ImmoBoost'),
  section: z.string(),
  rows: z.array(z.unknown()).max(MAX_ROWS),
});

export interface ImportResult {
  dryRun: boolean;
  /** Keys of the rows that are new. */
  created: string[];
  /** Keys of the rows that change. */
  updated: string[];
  /** How many rows already match. */
  unchanged: number;
}

/** Rolls back a preview after it ran in full. */
class Preview extends Error {}

/** Downloads and uploads the data behind the admin screens as JSON files. */
@Injectable()
export class TransferService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly passwordReset: PasswordResetService,
    private readonly signIn: SignInService,
    private readonly stock: StockService,
  ) {}

  async export(actor: Actor, name: TransferSectionName) {
    const section = this.section(actor, name);
    const rows = await this.db.transaction((tx) => section.export(tx, new Refs(tx)));
    return { format: TRANSFER_FORMAT, version: TRANSFER_VERSION, section: name, exportedAt: new Date().toISOString(), rows };
  }

  /**
   * Creates or updates every row of the file, all or nothing. A dry run does the same and
   * rolls back, so its answer is exactly what the import would do.
   */
  async import(actor: Actor, name: TransferSectionName, file: unknown, dryRun: boolean): Promise<ImportResult> {
    const section = this.section(actor, name);
    const doc = validate(fileSchema, file);
    if (doc.section !== name) throw new BadRequestException(`This file holds "${doc.section}", not "${name}"`);
    const rows = this.parseRows(section, doc.rows);

    const result: ImportResult = { dryRun, created: [], updated: [], unchanged: 0 };
    const afterCommit: (() => unknown)[] = [];
    try {
      await this.db.transaction(async (tx) => {
        const refs = new Refs(tx);
        const existing = new Map((await section.export(tx, refs)).map((r) => [section.key(r), r]));
        const ctx: ImportContext = {
          tx,
          actor,
          refs,
          services: { passwordReset: this.passwordReset, signIn: this.signIn, stock: this.stock },
          afterCommit: (fn) => afterCommit.push(fn),
        };
        for (const [i, row] of rows.entries()) {
          const key = section.key(row);
          const current = existing.get(key);
          if (current && matches(row, current)) {
            result.unchanged++;
            continue;
          }
          try {
            await section.apply(ctx, row, current);
          } catch (error) {
            throw problem(`Row ${i + 1} (${key})`, error);
          }
          (current ? result.updated : result.created).push(key);
        }
        try {
          await section.finish?.(ctx);
        } catch (error) {
          throw problem('After the import', error);
        }
        if (dryRun) throw new Preview();
      });
    } catch (error) {
      if (!(error instanceof Preview)) throw error;
      return result;
    }
    for (const fn of afterCommit) await fn();
    return result;
  }

  private section(actor: Actor, name: TransferSectionName): TransferSection {
    const section = TRANSFER_SECTIONS[name];
    if (!section.roles.includes(actor.role)) throw new ForbiddenException('Not allowed');
    return section;
  }

  /** Validates every row up front and reports all mistakes at once. */
  private parseRows(section: TransferSection, input: unknown[]): object[] {
    const problems: string[] = [];
    const rows: object[] = [];
    const seen = new Map<string, number>();
    for (const [i, raw] of input.entries()) {
      const parsed = section.row.safeParse(raw);
      if (!parsed.success) {
        for (const issue of parsed.error.issues.slice(0, 5)) problems.push(`Row ${i + 1}: ${issue.path.join('.') || 'row'}: ${issue.message}`);
        continue;
      }
      const key = section.key(parsed.data);
      const first = seen.get(key);
      if (first !== undefined) problems.push(`Row ${i + 1}: ${key} is also row ${first + 1}`);
      else seen.set(key, i);
      rows.push(parsed.data);
    }
    if (problems.length) {
      const shown = problems.slice(0, 50);
      if (problems.length > shown.length) shown.push(`… and ${problems.length - shown.length} more`);
      throw new BadRequestException({ statusCode: 400, error: 'Bad Request', message: shown });
    }
    return rows;
  }
}

/** Whether the existing row already has every value the file gives. */
function matches(row: object, existing: object): boolean {
  return Object.entries(row).every(([k, v]) => same(v, (existing as Record<string, unknown>)[k]));
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined || a === null || b === null) return a == null && b == null;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (typeof a === 'object' && typeof b === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return false;
}

/** A row that failed, as a 400 (or 409) naming the row. */
function problem(where: string, error: unknown): Error {
  const text = (message: string) => `${where}: ${message}`;
  if (error instanceof ImportProblem) return new BadRequestException(text(error.message));
  if (error instanceof WorkflowError) return new BadRequestException(text(error.message));
  if (error instanceof HttpException) {
    const body = error.getResponse() as { message?: string | string[] } | string;
    const message = typeof body === 'string' ? body : Array.isArray(body.message) ? body.message.join('; ') : (body.message ?? error.message);
    return new BadRequestException(text(message));
  }
  const pg = pgErrorOf(error);
  switch (pg?.code) {
    case '23505':
      return new BadRequestException(text(`already exists (${pg.detail ?? pg.constraint ?? 'unique'})`));
    case '23503':
      return new BadRequestException(text('is still in use or refers to something that does not exist'));
    case '23514':
      return new BadRequestException(text(`invalid value (${pg.constraint ?? 'check'})`));
    default:
      return error instanceof Error ? error : new Error(String(error));
  }
}
