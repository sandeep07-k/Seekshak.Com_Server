const express = require("express");
const router = express.Router();
const { listPosts, getNearbyPosts } = require("../controllers/tuitionController");

router.get("/", listPosts);
router.get("/nearby-posts", getNearbyPosts);

module.exports = router;
