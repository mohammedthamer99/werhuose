import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { hash } from "@node-rs/argon2";
import { authenticateAdminPin } from "../src/lib/auth/login.ts";
import { isTrustedRequestOrigin } from "../src/lib/auth/http.ts";
import { normalizePinInput, verifyAdminPin } from "../src/lib/auth/pin.ts";
import { shouldProtectPath } from "../src/lib/auth/proxy-policy.ts";
import { assertSessionUser } from "../src/lib/auth/guard-core.ts";
import {
  hashSessionToken,
  isSessionActive,
  pinFingerprint,
  type StoredAdminSession,
} from "../src/lib/auth/session-core.ts";
import { deleteSessionByToken } from "../src/lib/auth/session-service.ts";
import type {
  AdminAuthStore,
  RateLimitFailure,
} from "../src/lib/supabase/store.ts";
import type { SessionUser } from "../src/types/domain.ts";

const FAKE_PIN_HASH = "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHRzYWx0$ZmFrZWhhc2g";
const TOKEN = "a".repeat(43);

function createFakeStore(overrides: Partial<AdminAuthStore> = {}): AdminAuthStore {
  return {
    async createSession() {},
    async findSession() {
      return null;
    },
    async deleteSession() {},
    async deleteExpiredSessions() {},
    async deleteStalePinSessions() {},
    async claimAttempt() {
      return { allowed: true, retryAfterSeconds: 0, failures: 0 };
    },
    async recordFailure() {
      return { failures: 1, retryAfterSeconds: 0, lockedUntil: null };
    },
    async clearFailures() {},
    ...overrides,
  };
}

test("Argon2id PIN verification accepts the correct PIN and rejects a wrong one", async () => {
  const pinHash = await hash("246810", {
    algorithm: 2,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  assert.match(pinHash, /^\$argon2id\$/);
  assert.equal(await verifyAdminPin("246810", pinHash), true);
  assert.equal(await verifyAdminPin("246811", pinHash), false);
  assert.equal(await verifyAdminPin("246810", "not-an-argon2id-hash"), false);
});

test("PIN input must be exactly six digits and malformed input does not touch rate limits", async () => {
  assert.equal(normalizePinInput("123456"), "123456");
  assert.equal(normalizePinInput("12345"), null);
  assert.equal(normalizePinInput("1234567"), null);
  assert.equal(normalizePinInput("12345a"), null);
  assert.equal(normalizePinInput("١٢٣٤٥٦"), null);
  assert.equal(normalizePinInput(null), null);

  let claimed = false;
  const store = createFakeStore({
    async claimAttempt() {
      claimed = true;
      return { allowed: true, retryAfterSeconds: 0, failures: 0 };
    },
  });

  const result = await authenticateAdminPin("12345", {
    store,
    hash: FAKE_PIN_HASH,
    verifyPin: async () => true,
  });

  assert.equal(result.ok, false);
  assert.equal(claimed, false);
});

test("successful PIN login clears failures and stores only the hashed session token", async () => {
  const events: string[] = [];
  const created: { tokenHash: string; pinFingerprint: string; expiresAt: string }[] = [];
  const now = new Date("2026-01-01T00:00:00.000Z");

  const store = createFakeStore({
    async claimAttempt() {
      events.push("claim");
      return { allowed: true, retryAfterSeconds: 0, failures: 4 };
    },
    async clearFailures() {
      events.push("clear");
    },
    async deleteExpiredSessions(nowIso) {
      events.push(`expired:${nowIso}`);
    },
    async deleteStalePinSessions(fingerprint) {
      events.push(`stale:${fingerprint}`);
    },
    async createSession(input) {
      events.push("create");
      created.push(input);
    },
  });

  const result = await authenticateAdminPin("123456", {
    store,
    hash: FAKE_PIN_HASH,
    verifyPin: async (pin, pinHash) => pin === "123456" && pinHash === FAKE_PIN_HASH,
    now: () => now,
    generateToken: () => TOKEN,
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.token, TOKEN);
  assert.equal(result.expiresAt.toISOString(), "2026-01-01T12:00:00.000Z");
  assert.deepEqual(events, [
    "claim",
    "clear",
    `expired:${now.toISOString()}`,
    `stale:${pinFingerprint(FAKE_PIN_HASH)}`,
    "create",
  ]);
  assert.equal(created.length, 1);
  assert.equal(created[0].tokenHash, hashSessionToken(TOKEN));
  assert.notEqual(created[0].tokenHash, TOKEN);
  assert.equal(created[0].pinFingerprint, pinFingerprint(FAKE_PIN_HASH));
  assert.equal(created[0].expiresAt, "2026-01-01T12:00:00.000Z");
});

test("wrong PIN records a failure and surfaces the temporary lock delay", async () => {
  let recorded = 0;
  let cleared = 0;
  const failure: RateLimitFailure = {
    failures: 5,
    retryAfterSeconds: 30,
    lockedUntil: "2026-01-01T00:00:30.000Z",
  };

  const store = createFakeStore({
    async recordFailure() {
      recorded += 1;
      return failure;
    },
    async clearFailures() {
      cleared += 1;
    },
  });

  const result = await authenticateAdminPin("000000", {
    store,
    hash: FAKE_PIN_HASH,
    verifyPin: async () => false,
  });

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(recorded, 1);
  assert.equal(cleared, 0);
  assert.equal(result.retryAfterSeconds, 30);
  assert.match(result.error, /30/);
});

test("an active shared rate-limit lock blocks PIN verification before Argon2 runs", async () => {
  let verified = false;
  const store = createFakeStore({
    async claimAttempt() {
      return { allowed: false, retryAfterSeconds: 45, failures: 5 };
    },
  });

  const result = await authenticateAdminPin("123456", {
    store,
    hash: FAKE_PIN_HASH,
    verifyPin: async () => {
      verified = true;
      return true;
    },
  });

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(verified, false);
  assert.equal(result.retryAfterSeconds, 45);
  assert.match(result.error, /45/);
});

test("session validation rejects expired sessions and sessions from an old PIN", () => {
  const now = new Date("2026-01-01T12:00:00.000Z");
  const fingerprint = pinFingerprint(FAKE_PIN_HASH);
  const active: StoredAdminSession = {
    token_hash: "a".repeat(64),
    pin_fingerprint: fingerprint,
    expires_at: "2026-01-01T12:00:01.000Z",
  };

  assert.equal(isSessionActive(active, fingerprint, now), true);
  assert.equal(isSessionActive({ ...active, expires_at: now.toISOString() }, fingerprint, now), false);
  assert.equal(isSessionActive({ ...active, pin_fingerprint: "b".repeat(64) }, fingerprint, now), false);
  assert.equal(isSessionActive({ ...active, expires_at: "invalid" }, fingerprint, now), false);
  assert.equal(isSessionActive(null, fingerprint, now), false);
});

test("logout deletes the stored session by token hash and ignores malformed tokens", async () => {
  const deleted: string[] = [];
  const store = createFakeStore({
    async deleteSession(tokenHash) {
      deleted.push(tokenHash);
    },
  });

  assert.equal(await deleteSessionByToken(TOKEN, store), true);
  assert.deepEqual(deleted, [hashSessionToken(TOKEN)]);
  assert.equal(await deleteSessionByToken("bad-token", store), false);
  assert.equal(deleted.length, 1);
});

test("origin validation accepts same-origin requests and rejects cross-site or missing-origin requests", () => {
  const base = {
    host: "warehouse.example",
    "x-forwarded-proto": "https",
  };

  assert.equal(
    isTrustedRequestOrigin(
      new Headers({ ...base, origin: "https://warehouse.example" }),
      null,
    ),
    true,
  );
  assert.equal(
    isTrustedRequestOrigin(
      new Headers({ ...base, origin: "https://evil.example" }),
      null,
    ),
    false,
  );
  assert.equal(
    isTrustedRequestOrigin(
      new Headers({ ...base, "sec-fetch-site": "same-origin" }),
      null,
    ),
    true,
  );
  assert.equal(
    isTrustedRequestOrigin(
      new Headers({ ...base, "sec-fetch-site": "cross-site" }),
      null,
    ),
    false,
  );
  assert.equal(isTrustedRequestOrigin(new Headers(base), null), false);
  assert.equal(
    isTrustedRequestOrigin(
      new Headers({
        host: "localhost:3000",
        origin: "http://localhost:3000",
      }),
      null,
    ),
    true,
  );
  assert.equal(
    isTrustedRequestOrigin(
      new Headers({ ...base, origin: "https://warehouse.example" }),
      "https://other.example",
    ),
    false,
  );
});

test("guests are protected from dashboard routes and cannot pass session assertions", () => {
  assert.equal(shouldProtectPath("/dashboard"), true);
  assert.equal(shouldProtectPath("/inventory"), true);
  assert.equal(shouldProtectPath("/"), true);
  assert.equal(shouldProtectPath("/login"), false);
  assert.equal(shouldProtectPath("/api/google-sheets-sync"), false);

  assert.throws(() => assertSessionUser(null), /تسجيل الدخول/);
  assert.throws(() => assertSessionUser(undefined), /تسجيل الدخول/);

  const user: SessionUser = {
    id: "00000000-0000-0000-0000-000000000000",
    username: "admin",
    full_name: "مدير النظام",
    role: "super_admin",
    permissions: ["dashboard.view"],
  };
  assert.equal(assertSessionUser(user), user);
});

test("login UI is PIN-only, six digits, masked, numeric, and has no self-registration", () => {
  const form = readFileSync("src/components/layout/login-form.tsx", "utf8");
  const page = readFileSync("src/app/(auth)/login/page.tsx", "utf8");

  assert.match(form, /name="pin"/);
  assert.match(form, /type="password"/);
  assert.match(form, /inputMode="numeric"/);
  assert.match(form, /pattern="\[0-9\]\{6\}"/);
  assert.match(form, /maxLength=\{PIN_LENGTH\}/);
  assert.doesNotMatch(form, /name="username"|name="password"/);
  assert.doesNotMatch(page, /إنشاء حساب|تسجيل حساب|auth\/signup|signUp/i);
});

test("session cookie is HttpOnly, Secure in production, SameSite protects it, and protected modules enforce auth", () => {
  const cookie = readFileSync("src/lib/auth/cookie.ts", "utf8");
  assert.match(cookie, /httpOnly:\s*true/);
  assert.match(cookie, /secure:\s*process\.env\.NODE_ENV === "production"/);
  assert.match(cookie, /sameSite:\s*"lax"/);

  const auth = readFileSync("src/lib/auth.ts", "utf8");
  assert.doesNotMatch(auth, /DEFAULT_USER/);
  assert.match(auth, /getAdminPinHash/);
  assert.match(auth, /isTrustedRequestOrigin/);

  const admin = readFileSync("src/lib/supabase/admin.ts", "utf8");
  assert.match(admin, /assertSessionUser/);
  assert.match(admin, /getSessionUser/);

  for (const file of [
    "src/app/actions/companies.ts",
    "src/app/actions/migration.ts",
    "src/app/actions/pallets.ts",
    "src/app/actions/pieces.ts",
    "src/app/actions/reports.ts",
    "src/app/actions/stickers.ts",
  ]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /getActionUser/, `${file} must use getActionUser`);
  }

  const authActions = readFileSync("src/app/actions/auth.ts", "utf8");
  assert.match(authActions, /isTrustedRequestOrigin/);
  assert.doesNotMatch(authActions, /signInWithPassword/);

  const api = readFileSync("src/app/api/google-sheets-sync/route.ts", "utf8");
  assert.match(api, /isTrustedRequestOrigin/);
  assert.match(api, /getSessionUser/);

  for (const file of [
    "src/services/companies.service.ts",
    "src/services/pallets.service.ts",
    "src/services/pieces.service.ts",
    "src/services/stickers.service.ts",
    "src/services/reports.service.ts",
    "src/services/activity-log.service.ts",
    "src/services/dashboard.service.ts",
    "src/services/profiles.service.ts",
    "src/services/migration.service.ts",
  ]) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(
      source,
      /createClient\(\).*from "@\/lib\/supabase\/server"|@\/lib\/supabase\/server/,
      `${file} must not use the anonymous Supabase server client`,
    );
    assert.match(source, /createAdminClient/, `${file} must use the guarded admin client`);
  }
});
