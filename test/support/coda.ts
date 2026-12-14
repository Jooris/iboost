/** Builds CODA statements for tests: fixed 128-character records, positions as in the spec (1-based). */
function record(fields: [from: number, value: string][]): string {
  const line = Array.from({ length: 128 }, () => ' ');
  for (const [from, value] of fields) for (let i = 0; i < value.length; i++) line[from - 1 + i] = value[i];
  return line.join('');
}

export interface CodaMovement {
  ref: string;
  cents: number;
  /** DDMMYY */
  valueDate: string;
  debit?: boolean;
  structured?: string;
  communication?: string;
  name?: string;
  account?: string;
}

export function codaStatement(movements: CodaMovement[], statement = '001'): string {
  const lines = [record([[1, '0'], [2, '0000'], [6, '011226'], [128, '2']]), record([[1, '1'], [2, '0'], [6, 'BE68539007547034'], [126, '1']])];
  movements.forEach((m, i) => {
    const seq = String(i + 1).padStart(4, '0');
    const amount = String(m.cents * 10).padStart(15, '0');
    const comm = m.structured ? `101${m.structured}` : (m.communication ?? '').slice(0, 53);
    lines.push(
      record([
        [1, '21'],
        [3, seq],
        [7, '0000'],
        [11, m.ref.padEnd(21)],
        [32, m.debit ? '1' : '0'],
        [33, amount],
        [48, m.valueDate],
        [54, '00150000'],
        [62, m.structured ? '1' : '0'],
        [63, comm],
        [116, m.valueDate],
        [122, statement],
        [125, '0'],
        [126, '1'],
      ]),
    );
    lines.push(record([[1, '23'], [3, seq], [7, '0000'], [11, m.account ?? 'BE71096123456769'], [48, m.name ?? 'Immo A BV']]));
  });
  lines.push(record([[1, '8'], [2, '001']]), record([[1, '9']]));
  return lines.join('\r\n') + '\r\n';
}
