import type { Address } from '../api/types';

export const emptyAddress = (): Address => ({ street: '', houseNumber: '', box: null, postalCode: '', city: '' });
export const addressOf = (a: Address): Address => ({ street: a.street, houseNumber: a.houseNumber, box: a.box, postalCode: a.postalCode, city: a.city });
