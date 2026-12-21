import {
  registerOwner,
  normalizeEmail,
  validatePasswordStrength,
  recordAuditEvent,
} from "./ownerAuthentication.js";
import { configureRepositoryAdapter } from "./repositories.js";
import { createPostgresAdapter, sanitizeError } from "../db/index.js";

/**
 * Bootstraps the initial owner of the ST Production House platform from
 * BOOTSTRAP_OWNER_EMAIL / BOOTSTRAP_OWNER_PASSWORD.
 *
 * H2: this is consumed at boot (see configureRuntime in server.js), before
 * the HTTP surface can be reached, so a fresh deployment never exposes an
 * unauthenticated first-owner registration window while the operator
 * believes the bootstrap credentials protect it. The variables are removed
 * from the environment as soon as they have been read — created, already
 * completed, or invalid — and the operator is warned to remove them from
 * the deployment configuration too. Secret values are never logged.
 *
 * `adapter` is the already-configured storage adapter (PostgreSQL or the
 * labelled demo adapter). The standalone CLI passes a PostgreSQL adapter.
 * Without an adapter the repository adapter configured elsewhere is used,
 * and the race-safe createInitial transaction still refuses a second owner.
 */
export async function bootstrapOwner({ adapter = null, env = process.env } = {}) {
  const email = env.BOOTSTRAP_OWNER_EMAIL;
  const password = env.BOOTSTRAP_OWNER_PASSWORD;
  // Consume immediately: the password must not linger in the process
  // environment (child processes, /proc) after this one boot-time use.
  delete env.BOOTSTRAP_OWNER_EMAIL;
  delete env.BOOTSTRAP_OWNER_PASSWORD;

  if (!email && !password) {
    return { status: "skipped", reason: "MISSING_ENV_VARS" };
  }
  if (!email || !password) {
    // Half-configured bootstrap is an operator error; fail closed rather
    // than silently falling back to open first-owner registration.
    throw new Error(
      "BOOTSTRAP_ERROR: BOOTSTRAP_OWNER_EMAIL and BOOTSTRAP_OWNER_PASSWORD must be set together"
    );
  }

  const normEmail = normalizeEmail(email);
  if (!normEmail || !normEmail.includes("@")) {
    throw new Error("BOOTSTRAP_ERROR: Invalid email address format");
  }
  validatePasswordStrength(password);

  if (adapter) configureRepositoryAdapter(adapter);

  if (adapter && typeof adapter.query === "function") {
    const existing = await adapter.query(
      "SELECT count(*)::integer AS count FROM owners"
    );
    if (Number(existing.rows[0]?.count ?? 0) > 0) {
      console.warn(
        JSON.stringify({
          level: "warn",
          code: "BOOTSTRAP_OWNER_ALREADY_COMPLETED",
          message:
            "An owner already exists; bootstrap credentials were ignored. Remove BOOTSTRAP_OWNER_EMAIL and BOOTSTRAP_OWNER_PASSWORD from the deployment configuration.",
        })
      );
      return { status: "already_completed" };
    }
  }

  let owner;
  try {
    owner = await registerOwner(normEmail, password, "owner");
  } catch (error) {
    if (
      error?.message === "OWNER_BOOTSTRAP_ALREADY_COMPLETED" ||
      error?.message === "DUPLICATE_OWNER_EMAIL_REJECTED"
    ) {
      console.warn(
        JSON.stringify({
          level: "warn",
          code: "BOOTSTRAP_OWNER_ALREADY_COMPLETED",
          message:
            "An owner already exists; bootstrap credentials were ignored. Remove BOOTSTRAP_OWNER_EMAIL and BOOTSTRAP_OWNER_PASSWORD from the deployment configuration.",
        })
      );
      return { status: "already_completed" };
    }
    throw error;
  }

  await recordAuditEvent(owner.id, "owner_registered", { bootstrapEnv: true });
  console.warn(
    JSON.stringify({
      level: "warn",
      code: "BOOTSTRAP_OWNER_CREATED",
      message:
        "Initial owner created from bootstrap environment. Remove BOOTSTRAP_OWNER_EMAIL and BOOTSTRAP_OWNER_PASSWORD from the deployment configuration now.",
    })
  );
  return { status: "created", ownerId: owner.id };
}

// Support running directly from command line
if (process.argv[1]?.endsWith("bootstrap.js")) {
  bootstrapOwner({ adapter: createPostgresAdapter() })
    .then((res) => {
      console.log(JSON.stringify({ code: "BOOTSTRAP_COMPLETE", status: res.status }));
      process.exit(0);
    })
    .catch((err) => {
      const sanitized = sanitizeError(err);
      console.warn(JSON.stringify({ code: "BOOTSTRAP_FAILED", errorName: sanitized.name || "Error" }));
      process.exit(1);
    });
}
