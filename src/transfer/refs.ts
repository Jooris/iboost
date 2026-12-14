import type { Database, Tx } from '../db/database.js';
import { immoCompanies, items, users, vans, warehouses } from '../db/schema.js';
import { CONFIG_LISTS, type ConfigListName } from '../config/config-lists.js';
import { ImportProblem } from './transfer.types.js';

type Kind = ConfigListName | 'companies' | 'items' | 'users' | 'warehouses' | 'vans';
interface Lookup {
  ids: Map<string, string[]>;
  keys: Map<string, string>;
}

const OTHER: Record<Exclude<Kind, ConfigListName>, { noun: string; by: string }> = {
  companies: { noun: 'company', by: 'named' },
  items: { noun: 'item', by: 'with SKU' },
  users: { noun: 'user', by: 'with e-mail' },
  warehouses: { noun: 'warehouse', by: 'named' },
  vans: { noun: 'van', by: 'with license plate' },
};

/**
 * Translates between database ids and the natural keys files use: codes for list values,
 * names for companies and warehouses, SKUs for items, e-mail addresses for users, plates for vans.
 */
export class Refs {
  private readonly cache = new Map<Kind, Promise<Lookup>>();

  constructor(private readonly db: Database | Tx) {}

  /** The id for a key; an unknown or ambiguous key is the file's mistake. */
  async id(kind: Kind, key: string): Promise<string> {
    const ids = (await this.lookup(kind)).ids.get(key) ?? [];
    if (ids.length === 1) return ids[0];
    const what = kind in OTHER ? OTHER[kind as keyof typeof OTHER] : { noun: `${kind} value`, by: 'with code' };
    throw new ImportProblem(ids.length === 0 ? `No ${what.noun} ${what.by} "${key}"` : `Several ${what.noun}s are ${what.by} "${key}"`);
  }

  async optionalId(kind: Kind, key: string | null | undefined): Promise<string | null | undefined> {
    return key === null || key === undefined ? key : this.id(kind, key);
  }

  /** The key of an id, for an export. */
  async key(kind: Kind, id: string): Promise<string> {
    return (await this.lookup(kind)).keys.get(id) ?? id;
  }

  async optionalKey(kind: Kind, id: string | null): Promise<string | null> {
    return id === null ? null : this.key(kind, id);
  }

  private lookup(kind: Kind): Promise<Lookup> {
    let lookup = this.cache.get(kind);
    if (!lookup) {
      lookup = this.load(kind).then((rows) => {
        const ids = new Map<string, string[]>();
        for (const r of rows) ids.set(r.key, [...(ids.get(r.key) ?? []), r.id]);
        return { ids, keys: new Map(rows.map((r) => [r.id, r.key])) };
      });
      this.cache.set(kind, lookup);
    }
    return lookup;
  }

  private load(kind: Kind): Promise<{ id: string; key: string }[]> {
    switch (kind) {
      case 'companies':
        return this.db.select({ id: immoCompanies.id, key: immoCompanies.name }).from(immoCompanies);
      case 'items':
        return this.db.select({ id: items.id, key: items.sku }).from(items);
      case 'users':
        return this.db.select({ id: users.id, key: users.email }).from(users);
      case 'warehouses':
        return this.db.select({ id: warehouses.id, key: warehouses.name }).from(warehouses);
      case 'vans':
        return this.db.select({ id: vans.id, key: vans.licensePlate }).from(vans);
      default: {
        const { table } = CONFIG_LISTS[kind];
        return this.db.select({ id: table.id, key: table.code }).from(table);
      }
    }
  }
}
