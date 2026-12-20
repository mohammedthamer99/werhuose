import assert from "node:assert/strict";
import test from "node:test";
import {
  ALL_PERMISSIONS,
  ACCOUNT_EMAIL_DOMAIN,
  authEmailForUsername,
  canAccessAccounts,
  canActorGrantPermissions,
  canAssignRole,
  canManageAccount,
  getEffectivePermissions,
  hasAnyPermission,
  hasPermission,
  landingPathFor,
  normalizeStoredPermissions,
} from "../src/lib/permissions.ts";

test("effective permissions: super admin gets everything; others only stored known keys", () => {
  assert.deepEqual(getEffectivePermissions("super_admin", []), ALL_PERMISSIONS);
  assert.deepEqual(
    getEffectivePermissions("employee", ["stickers.view", "unknown.key", "dashboard.view"]),
    ["dashboard.view", "stickers.view"],
  );
  assert.deepEqual(getEffectivePermissions("admin", null), []);
  assert.deepEqual(normalizeStoredPermissions("super_admin", ["dashboard.view"]), []);
  assert.deepEqual(
    normalizeStoredPermissions("admin", ["accounts.view", "bogus"]),
    ["accounts.view"],
  );
});

test("permission checks honor explicit grants and super admin bypass", () => {
  const superAdmin = { role: "super_admin", permissions: [] };
  assert.equal(hasPermission(superAdmin, "accounts.disable"), true);
  assert.equal(hasAnyPermission(superAdmin, ["reports.export"]), true);

  const employee = { role: "employee", permissions: ["inventory.view", "stickers.create"] };
  assert.equal(hasPermission(employee, "inventory.view"), true);
  assert.equal(hasPermission(employee, "inventory.edit"), false);
  assert.equal(hasAnyPermission(employee, ["materials.view", "stickers.create"]), true);
  assert.equal(hasAnyPermission(employee, ["materials.view", "reports.view"]), false);
});

test("role assignment and permission granting stay within hierarchy", () => {
  assert.equal(canAssignRole("employee", "employee"), false);
  assert.equal(canAssignRole("admin", "employee"), true);
  assert.equal(canAssignRole("admin", "admin"), false);
  assert.equal(canAssignRole("admin", "super_admin"), false);
  assert.equal(canAssignRole("super_admin", "admin"), true);
  assert.equal(canAssignRole("super_admin", "super_admin"), true);

  const admin = { role: "admin", permissions: ["dashboard.view", "accounts.view", "accounts.permissions"] };
  assert.equal(canActorGrantPermissions(admin, ["dashboard.view"]), true);
  assert.equal(canActorGrantPermissions(admin, ["dashboard.view", "accounts.view"]), true);
  assert.equal(canActorGrantPermissions(admin, ["dashboard.view", "accounts.disable"]), false);
  assert.equal(canActorGrantPermissions({ role: "super_admin", permissions: [] }, ALL_PERMISSIONS), true);
});

test("account management prevents self-edit, super admin targeting, and escalation", () => {
  const superTarget = { id: "super", role: "super_admin", permissions: [] };
  const adminTarget = { id: "admin", role: "admin", permissions: ["accounts.view"] };
  const employee = { id: "emp", role: "employee", permissions: ["dashboard.view", "inventory.view"] };
  const limitedEmployee = { id: "emp2", role: "employee", permissions: ["reports.view"] };

  const superActor = { id: "root", role: "super_admin", permissions: [] };
  const adminActor = { id: "admin", role: "admin", permissions: ["dashboard.view", "inventory.view", "accounts.view", "accounts.permissions"] };
  const employeeActor = { id: "emp", role: "employee", permissions: ["dashboard.view"] };

  assert.equal(canManageAccount(superActor, superTarget), false);
  assert.equal(canManageAccount(superActor, adminTarget), true);
  assert.equal(canManageAccount(superActor, employee), true);
  assert.equal(canManageAccount(superActor, { ...employee, id: "root" }), false);

  assert.equal(canManageAccount(adminActor, employee), true);
  assert.equal(canManageAccount(adminActor, limitedEmployee), false);
  assert.equal(canManageAccount(adminActor, adminTarget), false);
  assert.equal(canManageAccount(adminActor, superTarget), false);
  assert.equal(canManageAccount(adminActor, { ...employee, id: "admin" }), false);

  assert.equal(canManageAccount(employeeActor, limitedEmployee), false);
  assert.equal(canManageAccount(employeeActor, { ...employee, id: "emp" }), false);
});

test("accounts access requires an admin role plus accounts.view", () => {
  assert.equal(canAccessAccounts({ role: "super_admin", permissions: [] }), true);
  assert.equal(canAccessAccounts({ role: "admin", permissions: ["accounts.view"] }), true);
  assert.equal(canAccessAccounts({ role: "admin", permissions: [] }), false);
  assert.equal(canAccessAccounts({ role: "employee", permissions: ["accounts.view"] }), false);
});

test("landing route follows permission order and ignores admin-only routes for employees", () => {
  assert.equal(landingPathFor({ role: "super_admin", permissions: [] }), "/dashboard");
  assert.equal(landingPathFor({ role: "employee", permissions: ["stickers.view"] }), "/stickers");
  assert.equal(
    landingPathFor({ role: "employee", permissions: ["accounts.view", "settings.view"] }),
    "/settings",
  );
  assert.equal(landingPathFor({ role: "admin", permissions: ["accounts.view"] }), "/accounts");
  assert.equal(landingPathFor({ role: "employee", permissions: [] }), "/forbidden");
});

test("synthetic account emails are normalized", () => {
  assert.equal(authEmailForUsername("  Employee.One "), `employee.one@${ACCOUNT_EMAIL_DOMAIN}`);
});
