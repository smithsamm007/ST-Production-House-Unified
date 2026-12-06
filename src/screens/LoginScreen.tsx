import React, { useEffect, useState } from "react";
import type { LoginResult } from "../store/useProductionStore";

interface LoginScreenProps {
  onLogin: (email: string, password: string) => Promise<LoginResult>;
  onRegister?: (email: string, password: string) => Promise<LoginResult>;
  onVerifyTotp: (code: string) => Promise<LoginResult>;
  mfaRequired: boolean;
  busy: boolean;
  /** Session-level message from the store (expiry, backend unreachable…). */
  sessionError: string | null;
  sessionExpired: boolean;
  /** True when the backend has no claimed Owner account yet and allows first-run setup. */
  bootstrapAvailable?: boolean;
}

/**
 * Real Owner authentication.
 *
 * Credentials go straight to POST /api/auth/login (or POST /api/auth/register
 * on initial bootstrap); the server sets the HttpOnly session cookie and returns
 * the per-session CSRF token (plus an in-memory Bearer fallback for sandboxed
 * iframes), held in memory only by the API client.
 */
export const LoginScreen: React.FC<LoginScreenProps> = ({
  onLogin,
  onRegister,
  onVerifyTotp,
  mfaRequired,
  busy,
  sessionError,
  sessionExpired,
  bootstrapAvailable = false,
}) => {
  const [mode, setMode] = useState<"login" | "register">(
    bootstrapAvailable && onRegister ? "register" : "login"
  );
  const [modeChosenManually, setModeChosenManually] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!modeChosenManually && bootstrapAvailable && onRegister) {
      setMode("register");
    }
  }, [bootstrapAvailable, modeChosenManually, onRegister]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const result =
      mode === "register" && onRegister
        ? await onRegister(email, password)
        : await onLogin(email, password);
    setError(result.error);
    if (!result.error) setPassword("");
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const result = await onVerifyTotp(totpCode);
    setError(result.error);
    if (!result.error) setTotpCode("");
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#070B12] px-4 py-10">
      <div className="w-full max-w-[420px] space-y-4">
        <form
          onSubmit={mfaRequired ? handleMfaSubmit : handleSubmit}
          className="bg-[#0D1420] border border-[#1E2A40] rounded-2xl p-7 shadow-2xl space-y-5"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-[#101A2B] border border-[#2C3D5E] flex items-center justify-center font-display font-black text-xl text-[#22D3EE]">
              ST
            </div>
            <div>
              <h1 className="font-display font-bold text-base tracking-[0.15em] text-[#E8EEF8]">
                PRODUCTION HOUSE
              </h1>
              <p className="text-[11px] font-semibold tracking-[0.18em] text-[#8D9AB3] uppercase mt-0.5">
                Unified · Owner Console
              </p>
            </div>
          </div>

          <p className="text-xs text-[#8D9AB3] leading-relaxed">
            {mfaRequired
              ? "Multi-factor authentication is enabled for this Owner. Enter the current authenticator code to raise this session to high assurance."
              : mode === "register"
              ? "First-run setup: create your Owner email and strong password (at least 12 characters). Once claimed, open registration closes automatically."
              : "Sign in with your Owner credentials. Every value shown after sign-in comes directly from the authenticated backend API."}
          </p>

          {sessionExpired && (
            <div
              role="status"
              className="rounded-lg border border-[#FBBF24]/40 bg-[#FBBF24]/10 px-3 py-2 text-[11px] text-[#FBBF24]"
            >
              The previous session ended. Sign in again to continue.
            </div>
          )}

          {mfaRequired ? (
            <div>
              <label
                htmlFor="login-totp"
                className="block text-xs font-medium text-[#8D9AB3] mb-1.5"
              >
                Authenticator code
              </label>
              <input
                id="login-totp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/[^0-9]/g, ""))}
                placeholder="123456"
                className="w-full bg-[#101A2B] border border-[#1E2A40] focus:border-[#4F8CFF] rounded-lg px-3.5 py-2.5 text-sm font-mono tracking-[0.3em] text-[#E8EEF8] placeholder-[#8D9AB3]/60 outline-none transition-colors"
              />
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-xs font-medium text-[#8D9AB3] mb-1.5"
                >
                  Owner Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@example.com"
                  autoComplete="username"
                  className="w-full bg-[#101A2B] border border-[#1E2A40] focus:border-[#4F8CFF] rounded-lg px-3.5 py-2.5 text-sm text-[#E8EEF8] placeholder-[#8D9AB3]/60 outline-none transition-colors"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-[#8D9AB3] mb-1.5"
                >
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === "register" ? "Minimum 12 characters" : "Enter password"}
                  autoComplete={mode === "register" ? "new-password" : "current-password"}
                  className="w-full bg-[#101A2B] border border-[#1E2A40] focus:border-[#4F8CFF] rounded-lg px-3.5 py-2.5 text-sm text-[#E8EEF8] placeholder-[#8D9AB3]/60 outline-none transition-colors"
                />
              </div>
            </div>
          )}

          {(error || sessionError) && (
            <div role="alert" className="text-xs text-[#F87171] font-medium leading-relaxed">
              {error ?? sessionError}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full h-11 rounded-lg bg-[#4F8CFF] hover:bg-[#3B7DF8] disabled:opacity-60 text-[#070B12] font-bold text-sm transition-colors cursor-pointer"
          >
            {busy
              ? "Authenticating…"
              : mfaRequired
              ? "Verify code"
              : mode === "register"
              ? "Create Owner account"
              : "Sign in"}
          </button>

          {!mfaRequired && onRegister && (
            <div className="flex items-center justify-between text-[11px] text-[#8D9AB3]">
              <span>
                {mode === "login" ? "First-time setup on an empty database?" : "Owner already exists?"}
              </span>
              <button
                type="button"
                onClick={() => {
                  setModeChosenManually(true);
                  setMode(mode === "login" ? "register" : "login");
                  setError(null);
                }}
                className="text-[#4F8CFF] hover:underline font-medium cursor-pointer"
              >
                {mode === "login" ? "Bootstrap Owner" : "Back to Sign in"}
              </button>
            </div>
          )}

          <p className="text-[11px] text-[#8D9AB3] leading-relaxed">
            Sessions use an HttpOnly cookie plus a per-session CSRF token held in
            memory. No password, session token or CSRF token is stored in this
            browser. The first signup bootstraps the Owner account; afterwards
            registration is closed by the backend.
          </p>
        </form>
      </div>
    </div>
  );
};
