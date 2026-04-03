const { Queue } = require('bullmq');
const Redis = require('ioredis');

// Connects to Redis running in Docker container (port 6379)
const connection = new Redis({
  host: process.env.REDIS_HOST || '127.0.0.1',
  port: process.env.REDIS_PORT || 6379,
  maxRetriesPerRequest: null
});

// Three queues for three AI operations
const biomarkerQueue = new Queue('biomarker-processing', { connection });
const triageQueue = new Queue('triage-analysis', { connection });
const progressQueue = new Queue('progress-evaluation', { connection });

module.exports = {
  connection,
  biomarkerQueue,
  triageQueue,
  progressQueue
};
