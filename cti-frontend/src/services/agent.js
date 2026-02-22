// src/services/agent.js
import { request } from "./api";

const BASE_URL = "/api/agents";

export const agentService = {
  // Register or Update Agent (usually called by script, but maybe for manual entry)
  register: (data) =>
    request(`${BASE_URL}/register`, { method: "POST", body: data }),

  // List Agents (Admin)
  getAll: (params) => request(`${BASE_URL}`, { method: "GET", params }),

  // Get Agent Detail
  getById: (id) =>
    request(`${BASE_URL}/${encodeURIComponent(id)}`, { method: "GET" }),

  // Send Heartbeat (Simulated/Manual)
  sendHeartbeat: (payload) =>
    request(`${BASE_URL}/heartbeat`, { method: "POST", body: payload }),

  // Send Inventory (Simulated/Manual)
  sendInventory: (payload) =>
    request(`${BASE_URL}/inventory`, { method: "POST", body: payload }),

  // Get Deploy Config
  getConfig: () => request(`${BASE_URL}/config`, { method: "GET" }),

  // Get Registration Token
  getToken: () => request(`${BASE_URL}/token`, { method: "GET" }),

  // Delete Agent
  delete: (id) =>
    request(`${BASE_URL}/${encodeURIComponent(id)}`, { method: "DELETE" }),

  // Send Command to Agent
  sendCommand: (id, commandType, parameters = {}) =>
    request(`${BASE_URL}/${encodeURIComponent(id)}/command`, {
      method: "POST",
      body: { command_type: commandType, parameters },
    }),
};
