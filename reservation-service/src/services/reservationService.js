const inventoryClient = require('../clients/inventoryClient');
const { BookingRejectedError, ReservationNotFoundError, ValidationError } = require('../errors');
const { getPercentage, computeCapacity, computeAvailable } = require('./overbookingPolicy');
const { withLock } = require('./bookingLock');
const auditLogger = require('./bookingAuditLogger');

const reservations = new Map();
let sequence = 100000;

async function book(request) {
  const rooms = request.rooms;
  if (!Number.isInteger(rooms) || rooms <= 0) {
    throw new ValidationError('rooms must be a positive integer');
  }

  return withLock(`${request.propertyId}|${request.roomType}`, async () => {
    const inventory = await inventoryClient.getInventory(request.propertyId, request.roomType);
    const percentage = getPercentage(request.propertyId);
    const capacity = computeCapacity(inventory.publishedRooms, percentage);
    const available = computeAvailable(inventory.publishedRooms, inventory.bookedRooms, percentage);

    const auditBase = {
      propertyId: request.propertyId,
      roomType: request.roomType,
      publishedRooms: inventory.publishedRooms,
      bookedRooms: inventory.bookedRooms,
      percentage,
      capacity,
      requestedRooms: rooms,
    };

    if (rooms > available) {
      auditLogger.rejected(auditBase);
      throw new BookingRejectedError(
        `Not enough available ${request.roomType} rooms at ${request.propertyId}: ${rooms} requested, ${available} available`
      );
    }

    await inventoryClient.incrementBooked(request.propertyId, request.roomType, rooms);

    const reservationNumber = `BWR-${sequence++}`;
    const response = {
      reservationNumber,
      propertyId: request.propertyId,
      roomType: request.roomType,
      rooms,
      guestName: request.guestName,
      checkIn: request.checkIn,
      checkOut: request.checkOut,
    };

    reservations.set(reservationNumber, response);
    auditLogger.accepted({ ...auditBase, reservationNumber });
    return response;
  });
}

function find(reservationNumber) {
  const response = reservations.get(reservationNumber);
  if (!response) {
    throw new ReservationNotFoundError(`No reservation found with number ${reservationNumber}`);
  }
  return response;
}

async function getCapacity(propertyId, roomType) {
  const inventory = await inventoryClient.getInventory(propertyId, roomType);
  const percentage = getPercentage(propertyId);
  const capacity = computeCapacity(inventory.publishedRooms, percentage);
  const available = computeAvailable(inventory.publishedRooms, inventory.bookedRooms, percentage);
  return {
    publishedRooms: inventory.publishedRooms,
    bookedRooms: inventory.bookedRooms,
    percentage,
    capacity,
    available,
  };
}

async function checkAvailability(propertyId, roomType, rooms) {
  if (!Number.isInteger(rooms) || rooms <= 0) {
    throw new ValidationError('rooms must be a positive integer');
  }
  const info = await getCapacity(propertyId, roomType);
  return { canBook: rooms <= info.available, available: info.available };
}

function _reset() {
  reservations.clear();
  sequence = 100000;
}

module.exports = { book, find, getCapacity, checkAvailability, _reset };
