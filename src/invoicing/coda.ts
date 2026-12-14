/**
 * CODA (Belgian coded bank statements, Febelfin standard 2.x): fixed-width records of 128
 * characters. We only read the movements (record 2.1, with 2.2 and 2.3 for the rest of the
 * communication and the counterparty), and only credits: money coming in.
 */

export interface BankCredit {
  /** Unique per movement, so a statement imported twice adds nothing. */
  bankReference: string;
  amountCents: number;
  /** YYYY-MM-DD */
  valueDate: string;
  /** 12 digits, when the movement carries a Belgian structured communication. */
  structuredReference: string | null;
  communication: string | null;
  counterpartyName: string | null;
  counterpartyAccount: string | null;
}

interface Movement {
  key: string;
  sequence: string;
  detail: number;
  credit: boolean;
  amountCents: number;
  valueDate: string;
  structured: string | null;
  communication: string;
  counterpartyName: string;
  counterpartyAccount: string;
}

/** 1-based, inclusive positions as the CODA specification gives them. */
const field = (line: string, from: number, to: number) => line.slice(from - 1, to);

function codaDate(ddmmyy: string): string {
  if (!/^\d{6}$/.test(ddmmyy)) throw new CodaError(`Invalid date "${ddmmyy}"`);
  return `20${ddmmyy.slice(4, 6)}-${ddmmyy.slice(2, 4)}-${ddmmyy.slice(0, 2)}`;
}

export class CodaError extends Error {}

export function parseCoda(content: string): BankCredit[] {
  const lines = content.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length === 0 || !lines[0].startsWith('0')) throw new CodaError('Not a CODA file: it should start with a header record (0)');
  let account = '';
  const movements: Movement[] = [];
  let current: Movement | null = null;

  for (const raw of lines) {
    const line = raw.padEnd(128, ' ');
    const type = line[0];
    if (type === '1') {
      account = field(line, 6, 42).trim();
    } else if (type === '2') {
      const article = line[1];
      if (article === '1') {
        const sequence = field(line, 3, 6);
        const detail = Number(field(line, 7, 10));
        const bankRef = field(line, 11, 31).trim();
        const amount = field(line, 33, 47);
        if (!/^\d{15}$/.test(amount)) throw new CodaError(`Invalid amount "${amount}"`);
        const structuredFlag = line[61];
        const comm = field(line, 63, 115);
        let structured: string | null = null;
        let communication = comm;
        if (structuredFlag === '1') {
          // Type 101/102: Belgian structured communication, the 12 digits right after.
          const kind = comm.slice(0, 3);
          if (kind === '101' || kind === '102') structured = comm.slice(3, 15);
          communication = '';
        }
        const entryDate = field(line, 116, 121);
        const statement = field(line, 122, 124);
        current = {
          key: ['CODA', account, entryDate, statement, sequence, detail, bankRef].join(':'),
          sequence,
          detail,
          credit: line[31] === '0',
          amountCents: Number(amount.slice(0, 12)) * 100 + Number(amount.slice(12, 14)),
          valueDate: codaDate(field(line, 48, 53)),
          structured,
          communication,
          counterpartyName: '',
          counterpartyAccount: '',
        };
        movements.push(current);
      } else if (article === '2' && current) {
        if (current.structured === null) current.communication += field(line, 11, 63);
      } else if (article === '3' && current) {
        current.counterpartyAccount = field(line, 11, 47).trim();
        current.counterpartyName = field(line, 48, 82).trim();
        if (current.structured === null) current.communication += field(line, 83, 125);
      }
    } else if (type === '3' || type === '4' || type === '8' || type === '9' || type === '0') {
      // Information, free messages, balances, trailer: not needed.
      if (type !== '3') current = null;
    }
  }

  // A globalised movement (detail 0) is followed by its details: count the details only.
  const detailed = new Set(movements.filter((m) => m.detail > 0).map((m) => m.sequence));
  return movements
    .filter((m) => m.credit && !(m.detail === 0 && detailed.has(m.sequence)))
    .map((m) => ({
      bankReference: m.key,
      amountCents: m.amountCents,
      valueDate: m.valueDate,
      structuredReference: m.structured && /^\d{12}$/.test(m.structured) ? m.structured : null,
      communication: m.communication.replace(/\s+/g, ' ').trim() || null,
      counterpartyName: m.counterpartyName || null,
      counterpartyAccount: m.counterpartyAccount || null,
    }));
}
