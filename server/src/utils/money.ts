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

/** Sum of the lines as entered, which includes VAT. */
export function grossItemsHalalas(items: LineItem[]): number {
  return items.reduce((sum, item) => sum + lineTotalHalalas(item), 0);
}

/**
 * Line prices and discounts are entered including VAT, so VAT is taken out of
 * what remains after the discount. The returned subtotal and discount exclude
 * VAT: subtotal - discount + VAT = total.
 */
export function invoiceTotals(
  items: LineItem[],
  vatBasisPoints = 1500,
  discountHalalas = 0,
) {
  const grossHalalas = grossItemsHalalas(items);
  if (
    !Number.isInteger(discountHalalas) ||
    discountHalalas < 0 ||
    discountHalalas > grossHalalas
  ) {
    throw new Error('Invalid discount');
  }
  const totalHalalas = grossHalalas - discountHalalas;
  const vatAmountHalalas = Math.round((totalHalalas * vatBasisPoints) / (10_000 + vatBasisPoints));
  const subtotalHalalas = Math.round((grossHalalas * 10_000) / (10_000 + vatBasisPoints));
  return {
    subtotalHalalas,
    discountHalalas: subtotalHalalas - (totalHalalas - vatAmountHalalas),
    vatAmountHalalas,
    totalHalalas,
  };
}

export function formatSar(halalas: number): string {
  return `${(halalas / 100).toFixed(2)} ر.س`;
}
