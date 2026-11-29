import { describe, expect, it } from 'vitest';
import {
  discountFromBasisPoints,
  invoiceTotals,
  lineTotalHalalas,
} from '../src/utils/money.js';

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
      discountHalalas: 0,
      vatAmountHalalas: 1_500,
      totalHalalas: 11_500,
    });
  });

  it('charges VAT on the discounted amount and rounds once', () => {
    const totals = invoiceTotals(
      [{ seats: 1, periodMonths: 1, unitPriceHalalas: 10_001 }],
      1500,
      3_333,
    );
    expect(totals.discountHalalas).toBe(3_333);
    expect(totals.vatAmountHalalas).toBe(1_000);
    expect(totals.totalHalalas).toBe(7_668);
  });

  it('converts basis points to integer halalas and rejects invalid discounts', () => {
    expect(discountFromBasisPoints(10_001, 1_500)).toBe(1_500);
    expect(() => discountFromBasisPoints(10_000, 10_001)).toThrow();
    expect(() =>
      invoiceTotals([{ seats: 1, periodMonths: 1, unitPriceHalalas: 1_000 }], 1500, 1_001),
    ).toThrow();
  });

  it('rejects invalid line items', () => {
    expect(() => lineTotalHalalas({ seats: 0, periodMonths: 1, unitPriceHalalas: 100 })).toThrow();
  });
});
