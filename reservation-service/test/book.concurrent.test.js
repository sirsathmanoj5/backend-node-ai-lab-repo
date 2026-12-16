const request = require('supertest');
const app = require('../src/app');
const inventoryClient = require('../src/clients/inventoryClient');
const reservationService = require('../src/services/reservationService');
const overbookingPolicy = require('../src/services/overbookingPolicy');
const inventoryMock = require('./helpers/inventoryMock');

function booking(guestName) {
  return {
    propertyId: 'BLR-001',
    roomType: 'DELUXE',
    rooms: 1,
    guestName,
    checkIn: '2026-12-24',
    checkOut: '2026-12-26',
  };
}

describe('US2 concurrent last remaining room', () => {
  beforeEach(() => {
    inventoryMock.reset();
    inventoryMock.install(inventoryClient);
    reservationService._reset();
    overbookingPolicy._reset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('two overlapping requests for the last room yield at most one 201 (US2-3)', async () => {
    inventoryMock.setInventory({
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      publishedRooms: 10,
      bookedRooms: 11,
    });
    inventoryMock.setGetInventoryDelay(40);

    const [first, second] = await Promise.all([
      request(app).post('/api/reservations').send(booking('Guest A')),
      request(app).post('/api/reservations').send(booking('Guest B')),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([201, 409]);
    expect(inventoryMock.getRecord('BLR-001', 'DELUXE').bookedRooms).toBe(12);
  });
});
