const request = require('supertest');
const app = require('../src/app');
const inventoryClient = require('../src/clients/inventoryClient');
const reservationService = require('../src/services/reservationService');
const overbookingPolicy = require('../src/services/overbookingPolicy');
const inventoryMock = require('./helpers/inventoryMock');

function booking(overrides = {}) {
  return {
    propertyId: 'BLR-001',
    roomType: 'DELUXE',
    rooms: 1,
    guestName: 'Ada Lovelace',
    checkIn: '2026-12-24',
    checkOut: '2026-12-26',
    ...overrides,
  };
}

describe('US2 stop selling at the ceiling', () => {
  beforeEach(() => {
    inventoryMock.reset();
    inventoryMock.install(inventoryClient);
    reservationService._reset();
    overbookingPolicy._reset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('at ceiling, book 1 → 409 and no increment (US2-1, FR-005)', async () => {
    inventoryMock.setInventory({
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      publishedRooms: 10,
      bookedRooms: 12,
    });

    const response = await request(app).post('/api/reservations').send(booking());

    expect(response.status).toBe(409);
    expect(response.body.error).toBeDefined();
    expect(response.body.reservationNumber).toBeUndefined();
    expect(inventoryMock.getIncrementCount()).toBe(0);
    expect(inventoryMock.getRecord('BLR-001', 'DELUXE').bookedRooms).toBe(12);
  });

  test('1 remaining, request 2 → 409 entire request (US2-2, FR-006)', async () => {
    inventoryMock.setInventory({
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      publishedRooms: 10,
      bookedRooms: 11,
    });

    const response = await request(app).post('/api/reservations').send(booking({ rooms: 2 }));

    expect(response.status).toBe(409);
    expect(inventoryMock.getIncrementCount()).toBe(0);
    expect(inventoryMock.getRecord('BLR-001', 'DELUXE').bookedRooms).toBe(11);
  });

  test('rooms ≤ 0 is not confirmed (FR-004)', async () => {
    inventoryMock.setInventory({
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      publishedRooms: 10,
      bookedRooms: 0,
    });

    const zero = await request(app).post('/api/reservations').send(booking({ rooms: 0 }));
    const negative = await request(app).post('/api/reservations').send(booking({ rooms: -1 }));

    expect(zero.status).toBe(400);
    expect(negative.status).toBe(400);
    expect(inventoryMock.getIncrementCount()).toBe(0);
  });
});
