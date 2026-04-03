const express = require('express');
const router = express.Router();
const sseManager = require('../services/sse-manager');

// GET /api/sse/events
// Endpoint for the React dashboard to connect to the SSE stream
router.get('/events', (req, res) => {
  sseManager.addClient(req, res);
});

module.exports = router;
