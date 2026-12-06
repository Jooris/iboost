import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc, eq, getTableColumns } from 'drizzle-orm';
import { isImmoUser, type Actor } from '../auth/actor.js';
import type { Database } from '../db/database.js';
import { immoCompanies } from '../db/schema.js';
import { brandingSchema, type CreateCompany, type UpdateCompany } from './companies.schemas.js';

const { location: _location, ...companyColumns } = getTableColumns(immoCompanies);

@Injectable()
export class CompaniesService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Staff see every company; immo users only their own. */
  list(actor: Actor) {
    return this.db
      .select(companyColumns)
      .from(immoCompanies)
      .where(isImmoUser(actor) ? eq(immoCompanies.id, actor.immoCompanyId) : undefined)
      .orderBy(asc(immoCompanies.name));
  }

  async get(actor: Actor, id: string) {
    if (isImmoUser(actor) && actor.immoCompanyId !== id) throw new NotFoundException('Company not found');
    const [row] = await this.db.select(companyColumns).from(immoCompanies).where(eq(immoCompanies.id, id));
    if (!row) throw new NotFoundException('Company not found');
    return row;
  }

  async create(input: CreateCompany) {
    const [row] = await this.db.insert(immoCompanies).values(input).returning(companyColumns);
    return row;
  }

  async update(actor: Actor, id: string, input: UpdateCompany) {
    if (actor.role !== 'ADMIN') {
      // An immo company admin changes their own company's branding only.
      if (actor.role !== 'IMMO_ADMIN' || actor.immoCompanyId !== id) throw new NotFoundException('Company not found');
      const outside = Object.keys(input).filter((k) => !(k in brandingSchema.shape));
      if (outside.length) throw new ForbiddenException(`Only ImmoBoost can change: ${outside.join(', ')}`);
    }
    const [row] = await this.db.update(immoCompanies).set(input).where(eq(immoCompanies.id, id)).returning(companyColumns);
    if (!row) throw new NotFoundException('Company not found');
    return row;
  }
}
