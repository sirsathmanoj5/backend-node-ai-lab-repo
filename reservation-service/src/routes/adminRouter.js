const { Router } = require('express');
const { getPercentage, setPercentage } = require('../services/overbookingPolicy');

const router = Router();

router.get('/properties/:propertyId/overbooking-percentage', (req, res) => {
  res.json({ percentage: getPercentage(req.params.propertyId) });
});

router.put('/properties/:propertyId/overbooking-percentage', (req, res, next) => {
  try {
    const percentage = setPercentage(req.params.propertyId, req.body.percentage);
    res.json({ percentage });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
