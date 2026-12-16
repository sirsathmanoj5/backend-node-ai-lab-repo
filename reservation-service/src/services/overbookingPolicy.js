const { ValidationError } = require('../errors');

const DEFAULT_OVERBOOKING_PERCENTAGE = 20;
const overrides = new Map();

function getPercentage(propertyId) {
  if (overrides.has(propertyId)) {
    return overrides.get(propertyId);
  }
  return DEFAULT_OVERBOOKING_PERCENTAGE;
}

function setPercentage(propertyId, percentage) {
  if (!Number.isInteger(percentage) || percentage < 0 || percentage > 100) {
    throw new ValidationError('percentage must be an integer between 0 and 100');
  }
  overrides.set(propertyId, percentage);
  return percentage;
}

function computeCapacity(publishedRooms, percentage) {
  return Math.floor(publishedRooms * (1 + percentage / 100));
}

function computeAvailable(publishedRooms, bookedRooms, percentage) {
  return Math.max(0, computeCapacity(publishedRooms, percentage) - bookedRooms);
}

function _reset() {
  overrides.clear();
}

module.exports = {
  DEFAULT_OVERBOOKING_PERCENTAGE,
  getPercentage,
  setPercentage,
  computeCapacity,
  computeAvailable,
  _reset,
};
