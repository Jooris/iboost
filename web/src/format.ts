export const formatAddress = (a: { street: string; houseNumber: string; box?: string | null; postalCode: string; city: string }) =>
  `${a.street} ${a.houseNumber}${a.box ? ` bus ${a.box}` : ''}, ${a.postalCode} ${a.city}`;
