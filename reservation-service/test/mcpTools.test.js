const http = require('http');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const request = require('supertest');
const app = require('../src/app');
const { buildServer } = require('../src/agent/mcpTools');
const inventoryClient = require('../src/clients/inventoryClient');
const reservationService = require('../src/services/reservationService');
const overbookingPolicy = require('../src/services/overbookingPolicy');
const inventoryMock = require('./helpers/inventoryMock');

async function connectClient() {
  const server = buildServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'mcp-tools-test', version: '1.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return client;
}

function parseToolText(result) {
  return JSON.parse(result.content[0].text);
}

describe('Reservation Domain Agent MCP tools', () => {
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

  test('lists the three tools with read-only vs state-changing descriptions', async () => {
    const client = await connectClient();
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name).sort();
    expect(names).toEqual([
      'check_overbooking_availability',
      'create_reservation',
      'get_property_capacity',
    ]);

    const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
    expect(byName.get_property_capacity.description).toMatch(/read-only/i);
    expect(byName.check_overbooking_availability.description).toMatch(/read-only/i);
    expect(byName.check_overbooking_availability.description).toMatch(/without booking/i);
    expect(byName.create_reservation.description).toMatch(/exactly the requested number/i);
    expect(byName.create_reservation.description).toMatch(/without user confirmation/i);
    expect(byName.create_reservation.description).toMatch(/state-changing/i);
    expect(byName.create_reservation.description).toMatch(
      /confirmed must only be set to true after the user has explicitly agreed/i
    );
  });

  test('get_property_capacity returns service capacity with no inventory increment', async () => {
    const client = await connectClient();
    const result = await client.callTool({
      name: 'get_property_capacity',
      arguments: { propertyId: 'BLR-001', roomType: 'DELUXE' },
    });

    expect(result.isError).toBeUndefined();
    expect(parseToolText(result)).toEqual({
      publishedRooms: 10,
      bookedRooms: 11,
      percentage: 20,
      capacity: 12,
      available: 1,
    });
    expect(inventoryMock.getIncrementCount()).toBe(0);
  });

  test('check_overbooking_availability is read-only and reports whether the request fits', async () => {
    const client = await connectClient();
    const fits = await client.callTool({
      name: 'check_overbooking_availability',
      arguments: { propertyId: 'BLR-001', roomType: 'DELUXE', rooms: 1 },
    });
    const doesNotFit = await client.callTool({
      name: 'check_overbooking_availability',
      arguments: { propertyId: 'BLR-001', roomType: 'DELUXE', rooms: 2 },
    });

    expect(parseToolText(fits)).toEqual({ canBook: true, available: 1 });
    expect(parseToolText(doesNotFit)).toEqual({ canBook: false, available: 1 });
    expect(inventoryMock.getIncrementCount()).toBe(0);
  });

  test('create_reservation refuses before booking when confirmed is not true', async () => {
    const client = await connectClient();
    const result = await client.callTool({
      name: 'create_reservation',
      arguments: {
        propertyId: 'BLR-001',
        roomType: 'DELUXE',
        rooms: 1,
        guestName: 'Ada Lovelace',
        guestEmail: 'ada@example.com',
        checkIn: '2026-12-24',
        checkOut: '2026-12-26',
        confirmed: false,
      },
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/confirmed: true/i);
    expect(inventoryMock.getIncrementCount()).toBe(0);
  });

  test('create_reservation books exactly the requested rooms', async () => {
    const client = await connectClient();
    const result = await client.callTool({
      name: 'create_reservation',
      arguments: {
        propertyId: 'BLR-001',
        roomType: 'DELUXE',
        rooms: 1,
        guestName: 'Ada Lovelace',
        guestEmail: 'ada@example.com',
        checkIn: '2026-12-24',
        checkOut: '2026-12-26',
        confirmed: true,
      },
    });

    expect(result.isError).toBeFalsy();
    const body = parseToolText(result);
    expect(body.reservationNumber).toMatch(/^BWR-/);
    expect(body.rooms).toBe(1);
    expect(inventoryMock.getRecord('BLR-001', 'DELUXE').bookedRooms).toBe(12);
  });

  test('create_reservation returns the service rejection reason unchanged', async () => {
    const client = await connectClient();
    const result = await client.callTool({
      name: 'create_reservation',
      arguments: {
        propertyId: 'BLR-001',
        roomType: 'DELUXE',
        rooms: 2,
        guestName: 'Ada Lovelace',
        guestEmail: 'ada@example.com',
        checkIn: '2026-12-24',
        checkOut: '2026-12-26',
        confirmed: true,
      },
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(
      'Not enough available DELUXE rooms at BLR-001: 2 requested, 1 available'
    );
    expect(inventoryMock.getIncrementCount()).toBe(0);
  });

  test('unknown property returns the service reason unchanged', async () => {
    const client = await connectClient();
    const result = await client.callTool({
      name: 'get_property_capacity',
      arguments: { propertyId: 'NOPE', roomType: 'DELUXE' },
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe('Unknown property/room type: NOPE/DELUXE');
  });

  test('GET /mcp is not 404 (Streamable HTTP SSE stream)', async () => {
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const { port } = server.address();
      const status = await new Promise((resolve, reject) => {
        const req = http.get(
          {
            hostname: '127.0.0.1',
            port,
            path: '/mcp',
            headers: { Accept: 'text/event-stream' },
          },
          (res) => {
            const code = res.statusCode;
            req.destroy();
            resolve(code);
          }
        );
        req.on('error', (err) => {
          if (err.code === 'ECONNRESET') return;
          reject(err);
        });
      });
      expect(status).toBe(200);
    } finally {
      await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    }
  });

  test('POST /mcp is mounted on the Express app', async () => {
    const response = await request(app)
      .post('/mcp')
      .set('Accept', 'application/json, text/event-stream')
      .set('Content-Type', 'application/json')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'mcp-tools-test', version: '1.0.0' },
        },
      });

    expect(response.status).toBe(200);
    const body = typeof response.body === 'object' && response.body.result
      ? response.body
      : JSON.parse(response.text.replace(/^event: message\ndata: /, '').split('\n')[0]);
    expect(body.result.serverInfo.name).toBe('reservation-agent');
  });
});
