import { request } from "./api";

export async function getPartnerActiveTeams(activeWithinMinutes = 60) {
  return request(`/api/partner/admin/active-teams`, {
    method: "GET",
    params: { active_within_minutes: activeWithinMinutes },
  });
}

export async function getPartnerUsage({
  sinceHours = 24,
  clientId = "",
  limit = 200,
} = {}) {
  return request(`/api/partner/admin/usage`, {
    method: "GET",
    params: {
      since_hours: sinceHours,
      client_id: clientId || undefined,
      limit,
    },
  });
}

export async function getPartnerConfiguredClients() {
  return request(`/api/partner/admin/clients`, { method: "GET" });
}

export async function previewAddPartnerClient(payload) {
  return request(`/api/partner/admin/clients/preview-add`, {
    method: "POST",
    body: payload,
  });
}

export async function previewRevokePartnerClient(clientId) {
  return request(`/api/partner/admin/clients/preview-revoke`, {
    method: "POST",
    body: { client_id: clientId },
  });
}
