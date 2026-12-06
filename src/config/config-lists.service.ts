import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Database, Tx } from '../db/database.js';
import { WorkflowError } from '../workflow/workflow-error.js';
import { CONFIG_LISTS, CONFIG_LIST_NAMES, type ConfigListName } from './config-lists.js';

type Row = Record<string, unknown> & { id: string };
type Input = Record<string, unknown>;

/** CRUD for the configurable lists, keeping exactly one default per list or group. */
@Injectable()
export class ConfigListsService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async list(name: ConfigListName): Promise<Row[]> {
    const { table } = CONFIG_LISTS[name];
    return (await this.db.select().from(table).orderBy(asc(table.sortOrder), asc(table.code))) as Row[];
  }

  async all(): Promise<Record<ConfigListName, Row[]>> {
    const lists = await Promise.all(CONFIG_LIST_NAMES.map(async (n) => [n, await this.list(n)] as const));
    return Object.fromEntries(lists) as Record<ConfigListName, Row[]>;
  }

  create(name: ConfigListName, input: Input): Promise<Row> {
    const { table } = CONFIG_LISTS[name];
    return this.db.transaction(async (tx) => {
      const values = { ...input };
      const rule = CONFIG_LISTS[name].default;
      if (rule) {
        const group = rule.group ? values[rule.group] : undefined;
        if (values[rule.flag] === true) {
          await this.clearDefault(tx, name, group);
        } else if (!(await this.hasDefault(tx, name, group))) {
          values[rule.flag] = true; // the first of its group becomes the default
        }
      }
      const [row] = await tx.insert(table).values(values as never).returning();
      return row as Row;
    });
  }

  update(name: ConfigListName, id: string, input: Input): Promise<Row> {
    const { table } = CONFIG_LISTS[name];
    return this.db.transaction(async (tx) => {
      const [current] = (await tx.select().from(table).where(eq(table.id, id)).for('update')) as Row[];
      if (!current) throw new NotFoundException('Not found');
      const rule = CONFIG_LISTS[name].default;
      if (rule) {
        const isDefault = current[rule.flag] === true;
        const groupChanges = rule.group !== undefined && input[rule.group] !== undefined && input[rule.group] !== current[rule.group];
        if (isDefault && (input[rule.flag] === false || groupChanges || input.active === false)) {
          throw new WorkflowError('This is the default: make another one the default first');
        }
        if (input[rule.flag] === true && !isDefault) {
          await this.clearDefault(tx, name, rule.group ? (input[rule.group] ?? current[rule.group]) : undefined);
        }
      }
      const [row] = await tx.update(table).set(input as never).where(eq(table.id, id)).returning();
      return row as Row;
    });
  }

  async remove(name: ConfigListName, id: string): Promise<void> {
    const { table } = CONFIG_LISTS[name];
    const rule = CONFIG_LISTS[name].default;
    const [current] = (await this.db.select().from(table).where(eq(table.id, id))) as Row[];
    if (!current) throw new NotFoundException('Not found');
    if (rule && current[rule.flag] === true) {
      throw new WorkflowError('This is the default: make another one the default first');
    }
    // A row still in use fails on its foreign keys: 409 (AppExceptionFilter).
    await this.db.delete(table).where(eq(table.id, id));
  }

  private groupFilter(name: ConfigListName, group: unknown): SQL | undefined {
    const rule = CONFIG_LISTS[name].default;
    if (!rule?.group) return undefined;
    return eq(this.column(name, rule.group), group);
  }

  private async hasDefault(tx: Tx, name: ConfigListName, group: unknown): Promise<boolean> {
    const { table, default: rule } = CONFIG_LISTS[name];
    const [row] = await tx
      .select({ id: table.id })
      .from(table)
      .where(and(eq(this.column(name, rule!.flag), true), this.groupFilter(name, group)));
    return !!row;
  }

  private async clearDefault(tx: Tx, name: ConfigListName, group: unknown): Promise<void> {
    const { table, default: rule } = CONFIG_LISTS[name];
    await tx
      .update(table)
      .set({ [rule!.flag]: false } as never)
      .where(and(eq(this.column(name, rule!.flag), true), this.groupFilter(name, group)));
  }

  private column(name: ConfigListName, key: string): AnyPgColumn {
    return (CONFIG_LISTS[name].table as unknown as Record<string, AnyPgColumn>)[key];
  }
}
