const { Router } = require('express');
const reservationService = require('../services/reservationService');
const { BookingRejectedError, PropertyNotFoundError, ValidationError } = require('../errors');

const router = Router();

router.get('/.well-known/agent-card.json', (req, res) => {
  res.json({
    name: 'reservation-agent',
    description:
      'Reservation Domain Agent for Breezewood Hotels -- read capacity, check availability, create a reservation, all within the published overbooking policy.',
    skills: ['get_capacity', 'check_availability', 'create_reservation'],
  });
});

router.post('/a2a/tasks', async (req, res, next) => {
  const { skill, input } = req.body || {};
  try {
    let output;
    switch (skill) {
      case 'get_capacity':
        output = await getCapacity(input);
        break;
      case 'check_availability':
        output = await checkAvailability(input);
        break;
      case 'create_reservation':
        output = await createReservation(input);
        break;
      default:
        return res.status(400).json({
          status: 'failed',
          output: null,
          error: `Unknown skill: ${skill}`,
        });
    }
    res.json({ status: 'completed', output, error: null });
  } catch (err) {
    if (isBusinessRejection(err)) {
      return res.json({ status: 'failed', output: null, error: err.message });
    }
    next(err);
  }
});

function isBusinessRejection(err) {
  return (
    err instanceof BookingRejectedError
    || err instanceof PropertyNotFoundError
    || err instanceof ValidationError
    || err.businessRejection === true
  );
}

// In-process calls into reservationService (which itself uses inventoryClient).
// No capacity math here, and no HTTP client back to this app.
async function getCapacity(input = {}) {
  return reservationService.getCapacity(input.propertyId, input.roomType);
}

async function checkAvailability(input = {}) {
  return reservationService.checkAvailability(input.propertyId, input.roomType, input.rooms);
}

async function createReservation(input = {}) {
  if (input.confirmed !== true) {
    const err = new Error('create_reservation requires "confirmed": true in the task input');
    err.businessRejection = true;
    throw err;
  }
  return reservationService.book(input);
}

module.exports = router;
