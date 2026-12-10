import { Policy } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';

/** Prices and invoices are made by ImmoBoost's administrators. */
@Policy()
export class PricingPolicy {
  manage(user: Actor | null): boolean {
    return user?.role === 'ADMIN';
  }

  /** Immo users see their own company's invoices and what is still to be invoiced; ADMIN all. */
  readInvoices(user: Actor | null): boolean {
    return user?.role === 'ADMIN' || user?.role === 'IMMO_AGENT' || user?.role === 'IMMO_ADMIN';
  }
}

/** Installers don't see prices. */
export const seesPrices = (user: Actor): boolean => user.role !== 'INSTALLER';
