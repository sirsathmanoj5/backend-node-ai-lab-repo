const request = require('supertest');
const app = require('../src/app');
const inventoryClient = require('../src/clients/inventoryClient');
const reservationService = require('../src/services/reservationService');
const overbookingPolicy = require('../src/services/overbookingPolicy');
const auditLogger = require('../src/services/bookingAuditLogger');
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

const decisionFields = [
  'outcome',
  'propertyId',
  'roomType',
  'publishedRooms',
  'bookedRooms',
  'percentage',
  'capacity',
  'requestedRooms',
];

describe('FR-010 booking decision audit', () => {
  beforeEach(() => {
    inventoryMock.reset();
    inventoryMock.install(inventoryClient);
    reservationService._reset();
    overbookingPolicy._reset();
    auditLogger._reset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('accepted path records audit fields plus reservationNumber', async () => {
    inventoryMock.setInventory({
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      publishedRooms: 10,
      bookedRooms: 10,
    });

    const response = await request(app).post('/api/reservations').send(booking());
    expect(response.status).toBe(201);

    const entry = auditLogger._records().find((row) => row.outcome === 'accepted');
    expect(entry).toBeDefined();
    decisionFields.forEach((field) => expect(entry).toHaveProperty(field));
    expect(entry.reservationNumber).toBe(response.body.reservationNumber);
    expect(entry.capacity).toBe(12);
    expect(entry.requestedRooms).toBe(1);
  });

  test('rejected path records audit fields without a reservationNumber', async () => {
    inventoryMock.setInventory({
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      publishedRooms: 10,
      bookedRooms: 12,
    });

    const response = await request(app).post('/api/reservations').send(booking());
    expect(response.status).toBe(409);

    const entry = auditLogger._records().find((row) => row.outcome === 'rejected');
    expect(entry).toBeDefined();
    decisionFields.forEach((field) => expect(entry).toHaveProperty(field));
    expect(entry.reservationNumber).toBeUndefined();
  });
});
