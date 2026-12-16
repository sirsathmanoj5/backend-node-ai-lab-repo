const request = require('supertest');
const app = require('../src/app');
const overbookingPolicy = require('../src/services/overbookingPolicy');

describe('US3 admin overbooking percentage (FR-009)', () => {
  beforeEach(() => {
    overbookingPolicy._reset();
  });

  test('GET returns default 20 when no override is stored', async () => {
    const response = await request(app).get(
      '/api/admin/properties/BLR-001/overbooking-percentage'
    );

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ percentage: 20 });
  });

  test('PUT 0 then GET 0', async () => {
    const put = await request(app)
      .put('/api/admin/properties/BLR-001/overbooking-percentage')
      .send({ percentage: 0 });
    const get = await request(app).get(
      '/api/admin/properties/BLR-001/overbooking-percentage'
    );

    expect(put.status).toBe(200);
    expect(put.body).toEqual({ percentage: 0 });
    expect(get.body).toEqual({ percentage: 0 });
  });

  test('PUT 101 or negative → 400', async () => {
    const high = await request(app)
      .put('/api/admin/properties/BLR-001/overbooking-percentage')
      .send({ percentage: 101 });
    const negative = await request(app)
      .put('/api/admin/properties/BLR-001/overbooking-percentage')
      .send({ percentage: -1 });

    expect(high.status).toBe(400);
    expect(negative.status).toBe(400);
  });
});
