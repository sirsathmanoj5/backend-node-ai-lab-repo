const { PropertyNotFoundError } = require('../../src/errors');

const records = new Map();
let getDelayMs = 0;
let incrementCount = 0;

function key(propertyId, roomType) {
  return `${propertyId}|${String(roomType).toUpperCase()}`;
}

function reset() {
  records.clear();
  getDelayMs = 0;
  incrementCount = 0;
}

function setInventory({ propertyId, roomType, publishedRooms, bookedRooms = 0 }) {
  records.set(key(propertyId, roomType), {
    propertyId,
    roomType: String(roomType).toUpperCase(),
    publishedRooms,
    bookedRooms,
  });
}

function getRecord(propertyId, roomType) {
  return records.get(key(propertyId, roomType));
}

function setGetInventoryDelay(ms) {
  getDelayMs = ms;
}

function getIncrementCount() {
  return incrementCount;
}

async function getInventory(propertyId, roomType) {
  if (getDelayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, getDelayMs));
  }
  const row = records.get(key(propertyId, roomType));
  if (!row) {
    throw new PropertyNotFoundError(`Unknown property/room type: ${propertyId}/${roomType}`);
  }
  return { ...row };
}

async function incrementBooked(propertyId, roomType, rooms) {
  incrementCount += 1;
  const row = records.get(key(propertyId, roomType));
  if (!row) {
    throw new PropertyNotFoundError(`Unknown property/room type: ${propertyId}/${roomType}`);
  }
  row.bookedRooms += rooms;
  return { ...row };
}

function install(inventoryClient) {
  jest.spyOn(inventoryClient, 'getInventory').mockImplementation(getInventory);
  jest.spyOn(inventoryClient, 'incrementBooked').mockImplementation(incrementBooked);
}

module.exports = {
  reset,
  setInventory,
  getRecord,
  setGetInventoryDelay,
  getIncrementCount,
  getInventory,
  incrementBooked,
  install,
};
