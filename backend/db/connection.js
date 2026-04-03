const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'omnicare_db',
  user: process.env.DB_USER || 'omnicare',
  password: process.env.DB_PASSWORD || 'omnicare_dev',
});

module.exports = { pool };
