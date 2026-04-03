const express = require('express');
const router = express.Router();

// POST /api/auth/login
// Dummy login for hackathon
router.post('/login', (req, res) => {
  const { username } = req.body;
  
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }
  
  // Return dummy token and user info
  res.json({
    token: `dummy-jwt-token-for-${username}`,
    user: {
      id: 1,
      name: username === 'clinician' ? 'Dr. Sarah Smith' : username,
      role: 'clinician'
    }
  });
});

module.exports = router;
