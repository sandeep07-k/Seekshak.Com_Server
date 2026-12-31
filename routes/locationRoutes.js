const express = require("express");
const router = express.Router();
const locationController = require("../controllers/locationController");
const { requireAuth } = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");
const { locationUpdateSchema } = require("../utils/schemas");

// Public Mappls-backed place search & reverse geocoding (keys stay strictly on backend)
router.get("/status", locationController.getLocationStatus);
router.get("/search", locationController.searchLocation);
router.get("/reverse-geocode", locationController.reverseGeocodeLocation);
router.get("/eloc", locationController.resolveLocationEloc);

// Protected location saving & nearby tutor discovery
router.get("/me", requireAuth, locationController.getMyLocation);
router.post("/update", requireAuth, validate(locationUpdateSchema), locationController.updateLocation);
router.get("/nearby", requireAuth, locationController.getNearbyTutors);

module.exports = router;
