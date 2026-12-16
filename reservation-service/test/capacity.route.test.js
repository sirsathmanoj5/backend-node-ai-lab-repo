const request = require('supertest');
const app = require('../src/app');
const inventoryClient = require('../src/clients/inventoryClient');
const overbookingPolicy = require('../src/services/overbookingPolicy');
const inventoryMock = require('./helpers/inventoryMock');

describe('GET capacity (FR-010)', () => {
  beforeEach(() => {
    inventoryMock.reset();
    inventoryMock.install(inventoryClient);
    overbookingPolicy._reset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('returns publishedRooms, bookedRooms, percentage, capacity, available', async () => {
    inventoryMock.setInventory({
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      publishedRooms: 10,
      bookedRooms: 11,
    });

    const response = await request(app).get('/api/properties/BLR-001/rooms/DELUXE/capacity');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      publishedRooms: 10,
      bookedRooms: 11,
      percentage: 20,
      capacity: 12,
      available: 1,
    });
  });

  test('unknown property/room type → 404', async () => {
    const response = await request(app).get('/api/properties/NOPE/rooms/DELUXE/capacity');

    expect(response.status).toBe(404);
    expect(response.body.error).toBeDefined();
  });
});
