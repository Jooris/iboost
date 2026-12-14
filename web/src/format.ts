export const formatAddress = (a: { street: string; houseNumber: string; box?: string | null; postalCode: string; city: string }) =>
  `${a.street} ${a.houseNumber}${a.box ? ` bus ${a.box}` : ''}, ${a.postalCode} ${a.city}`;

/** Euro cents as money in the user's format, e.g. € 47,00. */
export const euros = (cents: number | null | undefined) =>
  cents == null ? '' : (cents / 100).toLocaleString(undefined, { style: 'currency', currency: 'EUR' });

/** A Belgian structured communication (12 digits) as +++123/4567/89012+++. */
export const structuredReference = (digits: string | null | undefined) =>
  digits ? `+++${digits.slice(0, 3)}/${digits.slice(3, 7)}/${digits.slice(7)}+++` : '';
