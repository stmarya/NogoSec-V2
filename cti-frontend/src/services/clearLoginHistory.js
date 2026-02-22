// src/services/account.js (partial)
// Tambahkan fungsi untuk clear login history
import { POST } from "./api";

export async function clearLoginHistory() {
  // Endpoint backend harus disiapkan: POST /api/users/me/activity/clear
  return POST("/api/users/me/activity/clear", {});
}
