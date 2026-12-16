const { Router } = require('express');
const reservationService = require('../services/reservationService');

const router = Router();

router.get('/:propertyId/rooms/:roomType/capacity', async (req, res, next) => {
  try {
    const result = await reservationService.getCapacity(req.params.propertyId, req.params.roomType);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
