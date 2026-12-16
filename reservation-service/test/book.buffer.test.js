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

describe('US1 accept bookings into the overbooking buffer', () => {
  beforeEach(() => {
    inventoryMock.reset();
    inventoryMock.install(inventoryClient);
    reservationService._reset();
    overbookingPolicy._reset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('10 published, 10 booked, book 1 → 201 (US1-1)', async () => {
    inventoryMock.setInventory({
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      publishedRooms: 10,
      bookedRooms: 10,
    });

    const response = await request(app).post('/api/reservations').send(booking());

    expect(response.status).toBe(201);
    expect(response.body.reservationNumber).toMatch(/^BWR-/);
    expect(inventoryMock.getRecord('BLR-001', 'DELUXE').bookedRooms).toBe(11);
  });

  test('10 published, 11 booked, book 1 → 201 (US1-2)', async () => {
    inventoryMock.setInventory({
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      publishedRooms: 10,
      bookedRooms: 11,
    });

    const response = await request(app).post('/api/reservations').send(booking());

    expect(response.status).toBe(201);
    expect(inventoryMock.getRecord('BLR-001', 'DELUXE').bookedRooms).toBe(12);
  });

  test('book within published inventory still 201 (US1-3)', async () => {
    inventoryMock.setInventory({
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      publishedRooms: 10,
      bookedRooms: 0,
    });

    const response = await request(app).post('/api/reservations').send(booking({ rooms: 2 }));

    expect(response.status).toBe(201);
    expect(response.body.rooms).toBe(2);
  });

  test('DELUXE buffer does not raise SUITE capacity (FR-002)', async () => {
    inventoryMock.setInventory({
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      publishedRooms: 10,
      bookedRooms: 10,
    });
    inventoryMock.setInventory({
      propertyId: 'BLR-001',
      roomType: 'SUITE',
      publishedRooms: 4,
      bookedRooms: 4,
    });

    const deluxe = await request(app).post('/api/reservations').send(booking());
    const suite = await request(app).post('/api/reservations').send(booking({ roomType: 'SUITE' }));

    expect(deluxe.status).toBe(201);
    expect(suite.status).toBe(409);
  });
});
