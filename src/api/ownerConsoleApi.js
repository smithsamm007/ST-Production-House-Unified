/**
 * Owner Console endpoint helpers.
 *
 * Every function maps to a real, mounted Express route. Nothing here invents a
 * response: when a capability has no backend route it is simply NOT exposed and
 * the screen reports UNAVAILABLE (see `BACKEND_GAPS`).
 *
 * Authorization is always the backend's session + CSRF contract; this module
 * never decides what the Owner may do.
 */

/** Capabilities the Day 2 console could not connect, with the exact gap. */
export const BACKEND_GAPS = Object.freeze({
  jobList:
    "No GET /api/jobs collection route exists; the console reads job counts from /api/metrics only.",
  jobControl:
    "No per-job pause/resume/cancel route is mounted for the console (queue control is /api/control/*), so job actions stay disabled.",
  mediaSlots:
    "Canonical media slots are console demo constructs; artifacts live at GET /api/productions/:id (artifacts[]).",
  providerQuota:
    "No provider latency/quota telemetry route exists; only GET /api/providers/catalog metadata is available.",
  ownerAvailability:
    "Owner availability is not persisted by any backend route; the toggle is disabled rather than faked.",
  delegationPolicies:
    "Delegation policy toggles have no backend route; the matrix is a read-only blueprint.",
  connectionWrite:
    "OAuth tokens stay out of browser state: /api/connections/directors/:agentId holds OAuth secret locators while /api/distribution-profiles manages governed publishing readiness, capabilities, and compliance audits.",
  approvalDecision:
    "Owner decisions bind to the exact artifact SHA-256 via POST /api/publishing-approvals/requests/:id/owner-decision; HERMES deadline checks run via POST /api/publishing-approvals/deadline/run.",
  memoryCharter:
    "Creative charters are not persisted; only GET /api/directors/:agentId/memory categories are durable.",
});

/**
 * @typedef {Object} OwnerIdentity
 * @property {string} id
 * @property {string} email
 * @property {string} role
 * @property {string} status
 * @property {boolean} [mfaEnabled]
 * @property {string|null} [csrfToken]
 * @property {{ id: string }|null} [session]
 */

/** @param {import("./client.js").OwnerApiClient} client */
export function createOwnerConsoleApi(client) {
  return {
    /* ------------------------------------------------------------- session */
    register(email, password) {
      return client.post("/api/auth/register", { email, password });
    },
    /** @returns {Promise<{owner: OwnerIdentity, csrfToken: string, bearerToken?: string, session: any}>} */
    async login(email, password) {
      const payload = await client.post("/api/auth/login", { email, password });
      const csrfToken = typeof payload?.csrfToken === "string" ? payload.csrfToken : null;
      const bearerToken = typeof payload?.bearerToken === "string" ? payload.bearerToken : null;
      client.setCsrfToken(csrfToken);
      client.setBearerToken(bearerToken);
      return payload;
    },
    /** Session restoration: the server is the only authority on identity. */
    async me() {
      const owner = await client.get("/api/auth/me");
      client.setCsrfToken(owner?.csrfToken ?? null);
      return owner;
    },
    async logout() {
      try {
        return await client.post("/api/auth/logout", undefined);
      } finally {
        client.clearCsrfToken();
        client.clearBearerToken();
      }
    },
    async verifyTotp(totpCode) {
      const payload = await client.post("/api/auth/mfa/verify", { totpCode });
      if (typeof payload?.bearerToken === "string") {
        client.setBearerToken(payload.bearerToken);
      }
      return payload;
    },
    listSessions() {
      return client.get("/api/auth/sessions");
    },
    revokeOtherSessions() {
      return client.del("/api/auth/sessions/other");
    },

    /* -------------------------------------------------------------- health */
    health() {
      return client.get("/api/health");
    },
    ready() {
      return client.get("/api/ready");
    },
    metrics() {
      return client.get("/api/metrics");
    },
    dashboardLedgerCharts() {
      return client.get("/api/dashboard/ledger-charts");
    },
    dashboardAcceptance() {
      return client.get("/api/dashboard/acceptance");
    },

    /* ----------------------------------------------------------- directors */
    listAgents() {
      return client.get("/api/agents");
    },
    listChannels() {
      return client.get("/api/channels");
    },
    createChannel({ slug, displayName, tagline, language, agentId }) {
      return client.post("/api/channels", { slug, displayName, tagline, language, agentId });
    },

    /* ----------------------------------------------------------- schedules */
    listDirectorSchedules() {
      return client.get("/api/scheduling/directors");
    },
    saveDirectorSchedule(agentId, schedule) {
      return client.put(`/api/scheduling/directors/${encodeURIComponent(agentId)}`, schedule);
    },
    runDirectorSchedule(agentId) {
      return client.post(`/api/scheduling/directors/${encodeURIComponent(agentId)}/run`, {});
    },

    /* ---------------------------------------------------------- production */
    listProductions() {
      return client.get("/api/productions");
    },
    getProductionDetail(releaseId) {
      return client.get(`/api/productions/${encodeURIComponent(releaseId)}`);
    },
    getProductionArtifact(releaseId, artifactId) {
      return client.get(
        `/api/productions/${encodeURIComponent(releaseId)}/artifacts/${encodeURIComponent(artifactId)}`
      );
    },
    createProduction({ channelId, title, season, episode }) {
      return client.post("/api/productions", { channelId, title, season, episode });
    },
    runProduction(releaseId) {
      return client.post(`/api/productions/${encodeURIComponent(releaseId)}/run`, {});
    },
    submitProductionForApproval(releaseId) {
      return client.post(`/api/productions/${encodeURIComponent(releaseId)}/submit-approval`, {});
    },

    /* ----------------------------------------------------------- approvals */
    listApprovals() {
      return client.get("/api/publishing-approvals/requests");
    },
    /**
     * @param {string} approvalId
     * @param {{ decision: string; artifactSha256: string; reason?: string | null }} body
     */
    submitOwnerApprovalDecision(approvalId, { decision, artifactSha256, reason = null }) {
      return client.post(
        `/api/publishing-approvals/requests/${encodeURIComponent(approvalId)}/owner-decision`,
        { decision, artifactSha256, reason }
      );
    },
    runApprovalDeadlineCycle() {
      return client.post("/api/publishing-approvals/deadline/run", {});
    },
    simulateApprovalTimeout(approvalId) {
      return client.post(
        `/api/publishing-approvals/requests/${encodeURIComponent(approvalId)}/simulate-timeout`,
        {}
      );
    },

    /* --------------------------------------------------------- connections */
    listConnections(agentId) {
      return client.get(`/api/connections/directors/${encodeURIComponent(agentId)}`);
    },
    providerCatalog() {
      return client.get("/api/providers/catalog");
    },

    /* ---------------------------------------------- distribution & audits */
    listDistributionProfiles(filters = {}) {
      const qs = new URLSearchParams();
      if (filters.directorId) qs.set("directorId", filters.directorId);
      if (filters.platform) qs.set("platform", filters.platform);
      const q = qs.toString();
      return client.get(`/api/distribution-profiles/profiles${q ? `?${q}` : ""}`);
    },
    upsertDistributionProfile(payload) {
      return client.put("/api/distribution-profiles/profiles", payload);
    },
    transitionDistributionProfile(directorId, platform, payload) {
      return client.post(
        `/api/distribution-profiles/profiles/${encodeURIComponent(directorId)}/${encodeURIComponent(platform)}/transition`,
        payload
      );
    },
    applyCredentialLifecycle(directorId, platform, payload) {
      return client.post(
        `/api/distribution-profiles/profiles/${encodeURIComponent(directorId)}/${encodeURIComponent(platform)}/credential-lifecycle`,
        payload
      );
    },
    listDistributionAudit(filters = {}) {
      const qs = new URLSearchParams();
      if (filters.directorId) qs.set("directorId", filters.directorId);
      if (filters.platform) qs.set("platform", filters.platform);
      const q = qs.toString();
      return client.get(`/api/distribution-profiles/audit${q ? `?${q}` : ""}`);
    },
    listPlatformCapabilities(filters = {}) {
      const qs = new URLSearchParams();
      if (filters.directorId) qs.set("directorId", filters.directorId);
      if (filters.platform) qs.set("platform", filters.platform);
      const q = qs.toString();
      return client.get(`/api/distribution-profiles/capabilities${q ? `?${q}` : ""}`);
    },
    upsertPlatformCapability(payload) {
      return client.put("/api/distribution-profiles/capabilities", payload);
    },
    listComplianceAudits(filters = {}) {
      const qs = new URLSearchParams();
      if (filters.directorId) qs.set("directorId", filters.directorId);
      if (filters.platform) qs.set("platform", filters.platform);
      const q = qs.toString();
      return client.get(`/api/distribution-profiles/compliance-audits${q ? `?${q}` : ""}`);
    },
    upsertComplianceAudit(payload) {
      return client.put("/api/distribution-profiles/compliance-audits", payload);
    },

    /* ------------------------------------------------------- shared quotas */
    listSharedQuotas(filters = {}) {
      const qs = new URLSearchParams();
      if (filters.platform) qs.set("platform", filters.platform);
      if (filters.directorId) qs.set("directorId", filters.directorId);
      const q = qs.toString();
      return client.get(`/api/quotas/shared-pool${q ? `?${q}` : ""}`);
    },
    upsertSharedQuotaPool(payload) {
      return client.put("/api/quotas/shared-pool/pools", payload);
    },
    reserveSharedQuota(payload) {
      return client.post("/api/quotas/shared-pool/reserve", payload);
    },
    commitSharedQuotaReservation(reservationId) {
      return client.post(
        `/api/quotas/shared-pool/reservations/${encodeURIComponent(reservationId)}/commit`,
        {}
      );
    },
    releaseSharedQuotaReservation(reservationId) {
      return client.post(
        `/api/quotas/shared-pool/reservations/${encodeURIComponent(reservationId)}/release`,
        {}
      );
    },

    /* ---------------------------------------------------------- commercial */
    listCommercialPrograms(directorId = "") {
      const q = directorId ? `?directorId=${encodeURIComponent(directorId)}` : "";
      return client.get(`/api/commercial/programs${q}`);
    },
    createCommercialProgram(payload) {
      return client.post("/api/commercial/programs", payload);
    },
    transitionCommercialProgramStatus(programId, payload) {
      return client.post(`/api/commercial/programs/${encodeURIComponent(programId)}/status`, payload);
    },
    listCommercialLedger(directorId = "") {
      const q = directorId ? `?directorId=${encodeURIComponent(directorId)}` : "";
      return client.get(`/api/commercial/ledger${q}`);
    },
    recordCommercialLedgerEntry(payload) {
      return client.post("/api/commercial/ledger", payload);
    },
    getCommercialSummary(directorId = "") {
      const q = directorId ? `?directorId=${encodeURIComponent(directorId)}` : "";
      return client.get(`/api/commercial/summary${q}`);
    },

    /* ---------------------------------------------------- HERMES -> ECC */
    listEccRequests(filters = {}) {
      const qs = new URLSearchParams();
      if (filters.status) qs.set("status", filters.status);
      if (filters.domain) qs.set("domain", filters.domain);
      const q = qs.toString();
      return client.get(`/api/ecc/engineering-requests${q ? `?${q}` : ""}`);
    },
    submitEccRequest(payload) {
      return client.post("/api/ecc/engineering-requests", payload);
    },
    triageEccRequest(requestId, payload) {
      return client.post(`/api/ecc/engineering-requests/${encodeURIComponent(requestId)}/triage`, payload);
    },
    closeEccRequest(requestId, payload) {
      return client.post(`/api/ecc/engineering-requests/${encodeURIComponent(requestId)}/close`, payload);
    },

    /* ---------------------------------------------------------- continuity */
    listWorldBibles(directorId = "") {
      const q = directorId ? `?directorId=${encodeURIComponent(directorId)}` : "";
      return client.get(`/api/continuity/worlds${q}`);
    },
    saveWorldBible(payload) {
      return client.post("/api/continuity/worlds", payload);
    },
    listCharacterReferences(directorId = "") {
      const q = directorId ? `?directorId=${encodeURIComponent(directorId)}` : "";
      return client.get(`/api/continuity/character-references${q}`);
    },

    /* ----------------------------------------------------------- telemetry */
    listTelemetry(directorId = "") {
      const q = directorId ? `?directorId=${encodeURIComponent(directorId)}` : "";
      return client.get(`/api/telemetry${q}`);
    },
    recordTelemetry(payload) {
      return client.post("/api/telemetry", payload);
    },
    summarizeTelemetry(directorId = "") {
      const q = directorId ? `?directorId=${encodeURIComponent(directorId)}` : "";
      return client.get(`/api/telemetry/summary${q}`);
    },

    /* -------------------------------------------------------- localization */
    listLocalizationPackages(directorId = "") {
      const q = directorId ? `?directorId=${encodeURIComponent(directorId)}` : "";
      return client.get(`/api/localization${q}`);
    },
    upsertLocalizationPackage(payload) {
      return client.post("/api/localization/packages", payload);
    },

    /* ------------------------------------------------------------ evidence */
    listEvidence() {
      return client.get("/api/evidence");
    },

    /* -------------------------------------------------------------- hermes */
    hermesOverview() {
      return client.get("/api/hermes/overview");
    },
    hermesDecisions(limit = 50) {
      return client.get(`/api/hermes/decisions?limit=${encodeURIComponent(limit)}`);
    },

    /* -------------------------------------------------------------- memory */
    listMemory(agentId) {
      return client.get(`/api/directors/${encodeURIComponent(agentId)}/memory`);
    },

    /* ---------------------------------------------------- director brains */
    fleetBrainTemplate() {
      return client.get("/api/fleet/brain-template");
    },
    fleetWorkerModes() {
      return client.get("/api/fleet/worker-modes");
    },
    destinationSlotsSummary() {
      return client.get("/api/fleet/destination-slots/summary");
    },
    getDirectorBrain(directorId) {
      return client.get(`/api/fleet/directors/${encodeURIComponent(directorId)}/brain`);
    },
    saveDirectorBrain(directorId, payload) {
      return client.put(`/api/fleet/directors/${encodeURIComponent(directorId)}/brain`, payload);
    },

    /* ------------------------------------------------------- communication */
    listMessages(agentId) {
      return client.get(`/api/director-comm/${encodeURIComponent(agentId)}/messages`);
    },
    sendMessage(agentId, { body, kind, clientMessageId }) {
      return client.post(`/api/director-comm/${encodeURIComponent(agentId)}/messages`, {
        body,
        kind,
        clientMessageId,
      });
    },
  };
}
