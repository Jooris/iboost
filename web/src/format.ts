export const formatAddress = (a: { street: string; houseNumber: string; box?: string | null; postalCode: string; city: string }) =>
  `${a.street} ${a.houseNumber}${a.box ? ` bus ${a.box}` : ''}, ${a.postalCode} ${a.city}`;

/** Euro cents as money in the user's format, e.g. € 47,00. */
export const euros = (cents: number | null | undefined) =>
  cents == null ? '' : (cents / 100).toLocaleString(undefined, { style: 'currency', currency: 'EUR' });
