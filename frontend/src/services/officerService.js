import axios from 'axios';
import { API_BASE_URL } from '../config/apiBaseUrl';

const API_URL = `${API_BASE_URL}/officers`;

// Helper function to get auth headers
const getAuthHeaders = () => {
  const token = localStorage.getItem('token');
  return {
    headers: {
      'Authorization': `Bearer ${token}`
    }
  };
};

const officerService = {
  // Get all officers for a specific batch (and optional program)
  getOfficersByBatch: async (batch, program = '') => {
    const params = new URLSearchParams();
    if (program && String(program).trim()) {
      params.append('program', String(program).trim());
    }
    const query = params.toString();
    const response = await axios.get(`${API_URL}/batch/${batch}${query ? `?${query}` : ''}`);
    return response.data;
  },

  // Get all officers with optional filters
  getAllOfficers: async (filters = {}) => {
    const params = new URLSearchParams();
    if (filters.batch) params.append('batch', filters.batch);
    if (filters.position) params.append('position', filters.position);
    
    const response = await axios.get(`${API_URL}?${params.toString()}`);
    return response.data;
  },

  // Get summary of all batches with officer counts
  getOfficersSummary: async () => {
    const response = await axios.get(`${API_URL}/summary`);
    return response.data;
  },

  // Assign a new officer (Teacher only)
  assignOfficer: async (data) => {
    const response = await axios.post(API_URL, data, getAuthHeaders());
    return response.data;
  },

  // Update an officer (Teacher only)
  updateOfficer: async (id, data) => {
    const response = await axios.put(`${API_URL}/${id}`, data, getAuthHeaders());
    return response.data;
  },

  // Remove an officer (Teacher only)
  removeOfficer: async (id) => {
    const response = await axios.delete(`${API_URL}/${id}`, getAuthHeaders());
    return response.data;
  },

  // Get current logged-in user's officer status
  getMyOfficerStatus: async () => {
    try {
      const response = await axios.get(`${API_URL}/my-status`, getAuthHeaders());
      return response.data;
    } catch (error) {
      console.warn('Error fetching officer status:', error);
      return { isOfficer: false, officer: null };
    }
  }
};

export default officerService;
