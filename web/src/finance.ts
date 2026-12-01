export const FUNDS = ['NSB', 'FTF'] as const;
export type Fund = (typeof FUNDS)[number];
export const HEADS = ['util', 'repair', 'stat', 'clean', 'sports', 'furn', 'other'] as const;

/** One money entry. `receipt` is money received (NSB) or collected (FTF), `opening` is the balance carried in at the start of `month`, `spend` is utilization. */
export interface Entry { id: string; fund: Fund; kind: 'receipt' | 'opening' | 'spend'; month: string; date: string; amount: number; note?: string; head?: string; at: number }
export interface Summary { prev: number; received: number; spent: number; balance: number; totalReceived: number }

/**
 * Balance sheet of one fund for one month: previous balance + received - spent = balance.
 * The previous balance starts from the latest "opening" entry on or before the month (months before it are ignored),
 * then adds what came in and subtracts what went out in the months in between. `totalReceived` is everything received
 * from that opening up to the end of the month, which is the NSB "total received so far".
 */
export function summarize(all: Entry[], fund: Fund, month: string): Summary {
  const e = all.filter((x) => x.fund === fund);
  const base = e.filter((x) => x.kind === 'opening' && x.month <= month).sort((a, b) => a.month.localeCompare(b.month) || a.at - b.at).pop();
  const from = base?.month ?? '';
  const inRange = (x: Entry, lo: boolean) => x.month >= from && (lo ? x.month < month : x.month === month);
  const sum = (kind: Entry['kind'], lo: boolean) => e.filter((x) => x.kind === kind && inRange(x, lo)).reduce((a, x) => a + x.amount, 0);
  const prev = (base?.amount ?? 0) + sum('receipt', true) - sum('spend', true);
  const received = sum('receipt', false), spent = sum('spend', false);
  const totalReceived = e.filter((x) => x.kind === 'receipt' && x.month >= from && x.month <= month).reduce((a, x) => a + x.amount, 0);
  return { prev, received, spent, balance: prev + received - spent, totalReceived };
}
export const rs = (n: number) => 'Rs ' + n.toLocaleString('en-PK', { maximumFractionDigits: 2 });
