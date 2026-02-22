import { GET, POST, PUT, DEL } from "./api";

export const users = {
  list(params = {}, opts = {}) {
    return GET("/api/users", params, opts);
  },
  retrieve(id, opts = {}) {
    return GET(`/api/users/${encodeURIComponent(id)}`, {}, opts);
  },
  create(payload, opts = {}) {
    return POST("/api/users", payload, opts);
  },
  update(id, payload, opts = {}) {
    return PUT(`/api/users/${encodeURIComponent(id)}`, payload, opts);
  },
  remove(id, opts = {}) {
    return DEL(`/api/users/${encodeURIComponent(id)}`, {}, opts);
  },
  // Optional: Reset Password, etc.
  resetPassword(id, payload, opts = {}) {
    return POST(`/api/users/${encodeURIComponent(id)}/reset-password`, payload, opts);
  },
};
