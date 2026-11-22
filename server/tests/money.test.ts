import { describe, expect, it } from 'vitest';
import { invoiceTotals, lineTotalHalalas } from '../src/utils/money.js';

describe('money helpers', () => {
  it('computes line total in integer halalas', () => {
    expect(lineTotalHalalas({ seats: 3, periodMonths: 2, unitPriceHalalas: 10_000 })).toBe(
      60_000,
    );
  });

  it('adds 15% VAT and never uses floats', () => {
    const totals = invoiceTotals([{ seats: 1, periodMonths: 1, unitPriceHalalas: 10_000 }]);
    expect(totals).toEqual({
      subtotalHalalas: 10_000,
      vatAmountHalalas: 1_500,
      totalHalalas: 11_500,
    });
  });

  it('rejects invalid line items', () => {
    expect(() => lineTotalHalalas({ seats: 0, periodMonths: 1, unitPriceHalalas: 100 })).toThrow();
  });
});
