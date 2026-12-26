const express = require("express");
const router = express.Router();
const locationController = require("../controllers/locationController");
const { requireAuth } = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");
const { locationUpdateSchema } = require("../utils/schemas");

router.post("/update", requireAuth, validate(locationUpdateSchema), locationController.updateLocation);
router.get("/nearby", requireAuth, locationController.getNearbyTutors);

module.exports = router;
