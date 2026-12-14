import type { PasswordResetService, SignInService } from '@nestjs/authentication';
import type { z } from 'zod';
import type { Actor } from '../auth/actor.js';
import type { Database, Tx } from '../db/database.js';
import type { StockService } from '../stock/stock.service.js';
import type { UserRole } from '../workflow/phases.js';
import type { Refs } from './refs.js';

/** What an import may use besides the transaction. */
export interface TransferServices {
  passwordReset: PasswordResetService;
  signIn: SignInService;
  stock: StockService;
}

export interface ImportContext {
  tx: Tx;
  actor: Actor;
  refs: Refs;
  services: TransferServices;
  /** Runs once the import is committed (never for a preview): mails, sign-outs. */
  afterCommit: (fn: () => unknown) => void;
}

/**
 * One admin screen's data as a JSON file. Rows refer to other data by code, SKU, e-mail or name,
 * never by database id, so a file can go from one installation to another.
 *
 * Import rule: each row in the file is created or updated to match; data that is not in the file
 * is left alone. Lists inside a row (a method's grounds, an installer's absences…) are replaced.
 */
export interface TransferSection<R extends object = object> {
  /** Who may download and upload it (the screen's roles). */
  roles: readonly UserRole[];
  /** Validates and normalizes one row of an uploaded file. */
  row: z.ZodType<R>;
  /** The row's natural key: how an uploaded row finds the existing one. */
  key(row: R): string;
  /** Every row, as the file holds it. */
  export(db: Database | Tx, refs: Refs): Promise<R[]>;
  /** Creates (`existing` undefined) or updates one row. */
  apply(ctx: ImportContext, row: R, existing: R | undefined): Promise<void>;
  /** Checks the rules that only hold for the whole set, after every row was applied. */
  finish?(ctx: ImportContext): Promise<void>;
}

export const defineSection = <R extends object>(section: TransferSection<R>) => section as unknown as TransferSection;

/** A row the import can't apply; reported with the row's number and key. */
export class ImportProblem extends Error {}
