/** All money is stored as integer halalas. Never use floating point for money. */

export type LineItem = {
  seats: number;
  periodMonths: number;
  unitPriceHalalas: number;
};

export function lineTotalHalalas(item: LineItem): number {
  if (item.seats <= 0 || item.periodMonths <= 0 || item.unitPriceHalalas < 0) {
    throw new Error('Invalid line item');
  }
  return item.seats * item.periodMonths * item.unitPriceHalalas;
}

export function invoiceTotals(items: LineItem[], vatBasisPoints = 1500) {
  const subtotalHalalas = items.reduce((sum, item) => sum + lineTotalHalalas(item), 0);
  const vatAmountHalalas = Math.round((subtotalHalalas * vatBasisPoints) / 10_000);
  return {
    subtotalHalalas,
    vatAmountHalalas,
    totalHalalas: subtotalHalalas + vatAmountHalalas,
  };
}

export function formatSar(halalas: number): string {
  return `${(halalas / 100).toFixed(2)} ر.س`;
}
