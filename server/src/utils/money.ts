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

/** Converts an optional percentage discount into integer halalas. */
export function discountFromBasisPoints(subtotalHalalas: number, basisPoints: number): number {
  if (!Number.isInteger(basisPoints) || basisPoints < 0 || basisPoints > 10_000) {
    throw new Error('Invalid discount basis points');
  }
  return Math.round((subtotalHalalas * basisPoints) / 10_000);
}

/**
 * VAT is charged on the discounted amount; the discount itself is never a
 * silent rewrite of the original line totals.
 */
export function invoiceTotals(
  items: LineItem[],
  vatBasisPoints = 1500,
  discountHalalas = 0,
) {
  const subtotalHalalas = items.reduce((sum, item) => sum + lineTotalHalalas(item), 0);
  if (
    !Number.isInteger(discountHalalas) ||
    discountHalalas < 0 ||
    discountHalalas > subtotalHalalas
  ) {
    throw new Error('Invalid discount');
  }
  const taxableHalalas = subtotalHalalas - discountHalalas;
  const vatAmountHalalas = Math.round((taxableHalalas * vatBasisPoints) / 10_000);
  return {
    subtotalHalalas,
    discountHalalas,
    vatAmountHalalas,
    totalHalalas: taxableHalalas + vatAmountHalalas,
  };
}

export function formatSar(halalas: number): string {
  return `${(halalas / 100).toFixed(2)} ر.س`;
}
