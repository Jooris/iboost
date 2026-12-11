import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PasswordResetService, SignInService } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, isNotNull, type SQL } from 'drizzle-orm';
import { IMMO_ROLES, isImmoUser, type Actor } from '../auth/actor.js';
import { normalizeEmail } from '../auth/users.repository.js';
import type { Database } from '../db/database.js';
import { users } from '../db/schema.js';
import type { CreateUser, ListUsers, OwnProfile, UpdateUser } from './users.schemas.js';

/** What the API shows of a user: never the password hash, only whether one is set. */
const userColumns = {
  id: users.id,
  email: users.email,
  firstName: users.firstName,
  lastName: users.lastName,
  phone: users.phone,
  role: users.role,
  locale: users.locale,
  immoCompanyId: users.immoCompanyId,
  active: users.active,
  hasPassword: isNotNull(users.passwordHash),
  createdAt: users.createdAt,
};

@Injectable()
export class UsersService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly passwordReset: PasswordResetService,
    private readonly signIn: SignInService,
  ) {}

  /** Staff see everyone; immo users only their own company. */
  list(actor: Actor, filter: ListUsers) {
    const conditions: (SQL | undefined)[] = [
      isImmoUser(actor) ? eq(users.immoCompanyId, actor.immoCompanyId) : undefined,
      filter.immoCompanyId ? eq(users.immoCompanyId, filter.immoCompanyId) : undefined,
      filter.role ? eq(users.role, filter.role) : undefined,
      filter.active !== undefined ? eq(users.active, filter.active) : undefined,
    ];
    return this.db
      .select(userColumns)
      .from(users)
      .where(and(...conditions))
      .orderBy(asc(users.lastName), asc(users.firstName));
  }

  async get(actor: Actor, id: string) {
    const [row] = await this.db.select(userColumns).from(users).where(and(eq(users.id, id), this.scope(actor)));
    if (!row) throw new NotFoundException('User not found');
    return row;
  }

  /** Creates the user and emails an invitation to choose a password. */
  async create(actor: Actor, input: CreateUser) {
    let immoCompanyId = input.immoCompanyId ?? null;
    if (actor.role === 'IMMO_ADMIN') {
      if (!IMMO_ROLES.includes(input.role)) throw new ForbiddenException('You can only add users of your company');
      immoCompanyId = actor.immoCompanyId;
    }
    const immoRole = IMMO_ROLES.includes(input.role);
    if (immoRole !== (immoCompanyId !== null)) {
      throw new BadRequestException(
        immoRole ? 'An immo company user needs an immo company' : 'ImmoBoost staff belong to no immo company',
      );
    }
    const [row] = await this.db
      .insert(users)
      .values({ ...input, email: normalizeEmail(input.email), immoCompanyId })
      .returning(userColumns);
    this.passwordReset.request(row.email);
    return row;
  }

  async update(actor: Actor, id: string, input: UpdateUser) {
    const target = await this.get(actor, id);
    if (actor.role === 'IMMO_ADMIN' && input.role && !IMMO_ROLES.includes(input.role)) {
      throw new ForbiddenException('You can only give immo company roles');
    }
    if (input.role && IMMO_ROLES.includes(input.role) !== IMMO_ROLES.includes(target.role)) {
      throw new BadRequestException('A user cannot move between ImmoBoost and an immo company');
    }
    if (id === actor.id && ((input.role && input.role !== actor.role) || input.active === false)) {
      throw new ForbiddenException('You cannot change your own role or deactivate yourself');
    }
    const [row] = await this.db.update(users).set(input).where(eq(users.id, id)).returning(userColumns);
    if (input.active === false) await this.signIn.signOutEverywhere(id);
    return row;
  }

  /** A user changes their own phone number or language. */
  async updateSelf(actor: Actor, input: OwnProfile) {
    const [row] = await this.db.update(users).set(input).where(eq(users.id, actor.id)).returning(userColumns);
    return row;
  }

  /** Sends a new invitation (or reset) link. */
  async invite(actor: Actor, id: string): Promise<void> {
    const target = await this.get(actor, id);
    if (!target.active) throw new BadRequestException('The user is deactivated');
    this.passwordReset.request(target.email);
  }

  /** Which users an actor may see and manage: their company's, or all for ImmoBoost. */
  private scope(actor: Actor): SQL | undefined {
    return isImmoUser(actor) ? eq(users.immoCompanyId, actor.immoCompanyId) : undefined;
  }
}
