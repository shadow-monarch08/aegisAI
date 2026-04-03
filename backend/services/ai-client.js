const axios = require('axios');

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8000';

const client = axios.create({
  baseURL: AI_SERVICE_URL,
  headers: {
    'Content-Type': 'application/json'
  },
  timeout: 60000 // 60 seconds to accommodate slower LLM generation while preventing endless lockups
});

module.exports = {
  async processBiomarker(assessmentData) {
    try {
      const response = await client.post('/api/biomarker', assessmentData);
      return response.data;
    } catch (error) {
      console.error('Error calling AI Biomarker endpoint:', error.response?.data || error.message);
      throw error;
    }
  },

  async performTriage(triageContext) {
    try {
      const response = await client.post('/api/triage', triageContext);
      return response.data;
    } catch (error) {
      console.error('Error calling AI Triage endpoint:', error.response?.data || error.message);
      throw error;
    }
  },

  async evaluateProgress(progressData) {
    try {
      const response = await client.post('/api/progress', progressData);
      return response.data;
    } catch (error) {
      console.error('Error calling AI Progress endpoint:', error.response?.data || error.message);
      throw error;
    }
  }
};
