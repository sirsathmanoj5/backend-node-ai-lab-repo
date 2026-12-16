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

describe('US3 a confirmation is a promise (FR-007, FR-009)', () => {
  beforeEach(() => {
    inventoryMock.reset();
    inventoryMock.install(inventoryClient);
    reservationService._reset();
    overbookingPolicy._reset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('0% still allows bookings up to published rooms (FR-009)', async () => {
    inventoryMock.setInventory({
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      publishedRooms: 10,
      bookedRooms: 9,
    });

    await request(app)
      .put('/api/admin/properties/BLR-001/overbooking-percentage')
      .send({ percentage: 0 });

    const within = await request(app).post('/api/reservations').send(booking());
    const extra = await request(app).post('/api/reservations').send(booking({ guestName: 'Extra' }));

    expect(within.status).toBe(201);
    expect(extra.status).toBe(409);
  });

  test('tightening to 0% does not withdraw an existing confirmation', async () => {
    inventoryMock.setInventory({
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      publishedRooms: 10,
      bookedRooms: 11,
    });

    const created = await request(app).post('/api/reservations').send(booking());
    expect(created.status).toBe(201);

    await request(app)
      .put('/api/admin/properties/BLR-001/overbooking-percentage')
      .send({ percentage: 0 });

    const lookup = await request(app).get(
      `/api/reservations/${created.body.reservationNumber}`
    );
    expect(lookup.status).toBe(200);
    expect(lookup.body.reservationNumber).toBe(created.body.reservationNumber);

    const next = await request(app).post('/api/reservations').send(booking({ guestName: 'Next' }));
    expect(next.status).toBe(409);
  });

  test('available is 0 not negative after booked exceeds the new capacity', async () => {
    inventoryMock.setInventory({
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      publishedRooms: 10,
      bookedRooms: 12,
    });

    await request(app)
      .put('/api/admin/properties/BLR-001/overbooking-percentage')
      .send({ percentage: 0 });

    const capacity = await request(app).get('/api/properties/BLR-001/rooms/DELUXE/capacity');

    expect(capacity.status).toBe(200);
    expect(capacity.body.available).toBe(0);
    expect(capacity.body.capacity).toBe(10);
  });
});
