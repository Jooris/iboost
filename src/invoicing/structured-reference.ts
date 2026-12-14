/**
 * Belgian structured communication ("gestructureerde mededeling", OGM/VCS): 10 digits and a
 * 2-digit check, the 10 digits modulo 97 (97 when that is 0). Shown as +++123/4567/89002+++.
 * Banks check it when the payer types it, so a payment that carries one names its invoice.
 */

/** The check digits for 10 digits. */
function check(base: string): string {
  const mod = Number(BigInt(base) % 97n);
  return String(mod === 0 ? 97 : mod).padStart(2, '0');
}

/** The reference of an invoice numbered YYYY-NNNN: year, the sequence on 6 digits, check. */
export function structuredReferenceFor(invoiceNumber: string): string {
  const m = /^(\d{4})-(\d{1,6})$/.exec(invoiceNumber);
  if (!m) throw new Error(`Unexpected invoice number ${invoiceNumber}`);
  const base = m[1] + m[2].padStart(6, '0');
  return base + check(base);
}

export function isValidStructuredReference(digits: string): boolean {
  return /^\d{12}$/.test(digits) && check(digits.slice(0, 10)) === digits.slice(10);
}

/** +++123/4567/89002+++ */
export function formatStructuredReference(digits: string): string {
  return `+++${digits.slice(0, 3)}/${digits.slice(3, 7)}/${digits.slice(7)}+++`;
}

/**
 * A valid structured reference in free text, as payers type it when their bank doesn't offer
 * the field: with or without +++ or *** and slashes, spaces or dots between the groups.
 */
export function findStructuredReference(text: string | null | undefined): string | null {
  if (!text) return null;
  const candidates = text.match(/\d[\d\s/.+*-]{10,24}\d/g) ?? [];
  for (const c of candidates) {
    const digits = c.replace(/\D/g, '');
    if (digits.length === 12 && isValidStructuredReference(digits)) return digits;
  }
  // Also 12 digits glued to other text.
  for (const m of text.matchAll(/(?<!\d)\d{12}(?!\d)/g)) if (isValidStructuredReference(m[0])) return m[0];
  return null;
}
