const {
  computeCapacity,
  computeAvailable,
} = require('../src/services/overbookingPolicy');

describe('capacity math (FR-001, FR-003, FR-009)', () => {
  test('10 published at 20% → capacity 12', () => {
    expect(computeCapacity(10, 20)).toBe(12);
  });

  test('4 published at 20% drops the fraction → capacity 4', () => {
    expect(computeCapacity(4, 20)).toBe(4);
  });

  test('0% → capacity equals published rooms', () => {
    expect(computeCapacity(10, 0)).toBe(10);
  });

  test('available is never negative when booked exceeds capacity', () => {
    expect(computeAvailable(10, 12, 0)).toBe(0);
  });

  test('available is capacity minus booked when under the ceiling', () => {
    expect(computeAvailable(10, 11, 20)).toBe(1);
  });
});
