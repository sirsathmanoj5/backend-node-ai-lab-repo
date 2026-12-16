const request = require('supertest');
const app = require('../src/app');
const inventoryClient = require('../src/clients/inventoryClient');
const reservationService = require('../src/services/reservationService');
const overbookingPolicy = require('../src/services/overbookingPolicy');
const inventoryMock = require('./helpers/inventoryMock');

function task(skill, input) {
  return request(app).post('/a2a/tasks').send({ skill, input });
}

describe('Reservation Domain Agent A2A interface', () => {
  beforeEach(() => {
    inventoryMock.reset();
    inventoryMock.install(inventoryClient);
    reservationService._reset();
    overbookingPolicy._reset();
    inventoryMock.setInventory({
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      publishedRooms: 10,
      bookedRooms: 11,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('GET /.well-known/agent-card.json lists the three skills', async () => {
    const response = await request(app).get('/.well-known/agent-card.json');
    expect(response.status).toBe(200);
    expect(response.body.name).toBe('reservation-agent');
    expect(response.body.description).toEqual(expect.any(String));
    expect(response.body.skills).toEqual([
      'get_capacity',
      'check_availability',
      'create_reservation',
    ]);
  });

  test('get_capacity returns the service snapshot as a completed task', async () => {
    const response = await task('get_capacity', { propertyId: 'BLR-001', roomType: 'DELUXE' });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'completed',
      output: {
        publishedRooms: 10,
        bookedRooms: 11,
        percentage: 20,
        capacity: 12,
        available: 1,
      },
      error: null,
    });
    expect(inventoryMock.getIncrementCount()).toBe(0);
  });

  test('check_availability is read-only', async () => {
    const fits = await task('check_availability', {
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      rooms: 1,
    });
    expect(fits.status).toBe(200);
    expect(fits.body).toEqual({
      status: 'completed',
      output: { canBook: true, available: 1 },
      error: null,
    });
    expect(inventoryMock.getIncrementCount()).toBe(0);
  });

  test('create_reservation without confirmed: true fails as HTTP 200 and does not book', async () => {
    const response = await task('create_reservation', {
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      rooms: 1,
      guestName: 'Ada Lovelace',
      guestEmail: 'ada@example.com',
      checkIn: '2026-12-24',
      checkOut: '2026-12-26',
    });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('failed');
    expect(response.body.output).toBeNull();
    expect(response.body.error).toMatch(/confirmed": true/);
    expect(inventoryMock.getIncrementCount()).toBe(0);
  });

  test('create_reservation with confirmed: true books in-process', async () => {
    const response = await task('create_reservation', {
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      rooms: 1,
      guestName: 'Ada Lovelace',
      guestEmail: 'ada@example.com',
      checkIn: '2026-12-24',
      checkOut: '2026-12-26',
      confirmed: true,
    });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('completed');
    expect(response.body.error).toBeNull();
    expect(response.body.output.reservationNumber).toMatch(/^BWR-/);
    expect(response.body.output.rooms).toBe(1);
    expect(inventoryMock.getRecord('BLR-001', 'DELUXE').bookedRooms).toBe(12);
  });

  test('over-capacity create_reservation is a failed task at HTTP 200', async () => {
    const response = await task('create_reservation', {
      propertyId: 'BLR-001',
      roomType: 'DELUXE',
      rooms: 2,
      guestName: 'Ada Lovelace',
      guestEmail: 'ada@example.com',
      checkIn: '2026-12-24',
      checkOut: '2026-12-26',
      confirmed: true,
    });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'failed',
      output: null,
      error: 'Not enough available DELUXE rooms at BLR-001: 2 requested, 1 available',
    });
    expect(inventoryMock.getIncrementCount()).toBe(0);
  });

  test('unknown skill is HTTP 400', async () => {
    const response = await task('invent_rooms', { propertyId: 'BLR-001' });
    expect(response.status).toBe(400);
    expect(response.body.status).toBe('failed');
    expect(response.body.output).toBeNull();
    expect(response.body.error).toMatch(/Unknown skill/);
  });
});
