const {
  getPercentage,
  setPercentage,
  _reset,
} = require('../src/services/overbookingPolicy');

describe('overbookingPolicy (FR-001, FR-009)', () => {
  beforeEach(() => {
    _reset();
  });

  test('defaults to 20 when no override is stored', () => {
    expect(getPercentage('BLR-001')).toBe(20);
  });

  test('setPercentage 0 is valid and returned by getPercentage', () => {
    expect(setPercentage('BLR-001', 0)).toBe(0);
    expect(getPercentage('BLR-001')).toBe(0);
    expect(getPercentage('HYD-001')).toBe(20);
  });

  test('setPercentage 100 is valid', () => {
    expect(setPercentage('BLR-001', 100)).toBe(100);
  });

  test('rejects non-numeric, negative, and values above 100', () => {
    expect(() => setPercentage('BLR-001', -1)).toThrow();
    expect(() => setPercentage('BLR-001', 101)).toThrow();
    expect(() => setPercentage('BLR-001', '20')).toThrow();
    expect(() => setPercentage('BLR-001', Number.NaN)).toThrow();
    expect(() => setPercentage('BLR-001', 20.5)).toThrow();
  });
});
