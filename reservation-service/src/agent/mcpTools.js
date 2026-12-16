const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { z } = require('zod');
const reservationService = require('../services/reservationService');

function textResult(payload) {
  return { content: [{ type: 'text', text: JSON.stringify(payload) }] };
}

function buildServer() {
  const server = new McpServer({ name: 'reservation-agent', version: '1.0.0' });

  server.registerTool(
    'get_property_capacity',
    {
      description:
        'Read the current capacity for a property and room type: published rooms, booked rooms, and remaining available rooms under the overbooking ceiling. Read-only. Does not create a reservation.',
      inputSchema: {
        propertyId: z.string().min(1, 'propertyId is required'),
        roomType: z.string().min(1, 'roomType is required'),
      },
    },
    async ({ propertyId, roomType }) => {
      const info = await reservationService.getCapacity(propertyId, roomType);
      return textResult(info);
    }
  );

  server.registerTool(
    'check_overbooking_availability',
    {
      description:
        'Check whether a given number of rooms can currently be booked for a property and room type, without booking them. Read-only. Uses reservation-service availability; does not create a reservation or change the requested quantity.',
      inputSchema: {
        propertyId: z.string().min(1, 'propertyId is required'),
        roomType: z.string().min(1, 'roomType is required'),
        rooms: z.number().int().positive('rooms must be a positive integer'),
      },
    },
    async ({ propertyId, roomType, rooms }) => {
      const result = await reservationService.checkAvailability(propertyId, roomType, rooms);
      return textResult(result);
    }
  );

  server.registerTool(
    'create_reservation',
    {
      description:
        'Create a reservation for a property, room type, number of rooms, and guest. Books exactly the requested number of rooms. Must not be used to book a different number of rooms without user confirmation. confirmed must only be set to true after the user has explicitly agreed to this exact booking in the current conversation -- never inferred from the request\'s own wording, and never set automatically. If reservation-service rejects the request (over capacity, unknown property/room type, invalid input), return the service\'s rejection reason unchanged — never silently adjust the quantity, never retry with a different number, and never report success on a rejection. State-changing.',
      inputSchema: {
        propertyId: z.string().min(1, 'propertyId is required'),
        roomType: z.string().min(1, 'roomType is required'),
        rooms: z.number().int().positive('rooms must be a positive integer'),
        guestName: z.string().min(1, 'guestName is required'),
        guestEmail: z.string().min(1, 'guestEmail is required'),
        checkIn: z.string().min(1, 'checkIn is required'),
        checkOut: z.string().min(1, 'checkOut is required'),
        confirmed: z.boolean(),
      },
    },
    async (input) => {
      if (input.confirmed !== true) {
        throw new Error(
          'create_reservation requires confirmed: true after the user has explicitly agreed to this exact booking; the booking was not attempted'
        );
      }
      const response = await reservationService.book(input);
      return textResult(response);
    }
  );

  return server;
}

// Stateless Streamable HTTP: a fresh transport (and server) per request.
// app.js already parses JSON globally — do not add a second express.json()
// on this route, or it will try to re-read a consumed request stream.
async function createMcpTransport() {
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  await buildServer().connect(transport);
  return transport;
}

module.exports = { buildServer, createMcpTransport };
