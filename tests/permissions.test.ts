import assert from "node:assert/strict";
import test from "node:test";
import {
  ALL_PERMISSIONS,
  getEffectivePermissions,
  hasAnyPermission,
  hasPermission,
  landingPathFor,
  normalizeStoredPermissions,
} from "../src/lib/permissions.ts";

test("effective permissions: super admin gets everything; others only stored known keys", () => {
  assert.deepEqual(getEffectivePermissions("super_admin", []), ALL_PERMISSIONS);
  assert.deepEqual(
    getEffectivePermissions("employee", [
      "stickers.view",
      "unknown.key",
      "dashboard.view",
    ]),
    ["dashboard.view", "stickers.view"],
  );
  assert.deepEqual(getEffectivePermissions("admin", null), []);
  assert.deepEqual(normalizeStoredPermissions("super_admin", ["dashboard.view"]), []);
  assert.deepEqual(
    normalizeStoredPermissions("admin", ["settings.edit", "bogus"]),
    ["settings.edit"],
  );
});

test("permission checks honor explicit grants and super admin bypass", () => {
  const superAdmin = { role: "super_admin", permissions: [] };
  assert.equal(hasPermission(superAdmin, "settings.edit"), true);
  assert.equal(hasAnyPermission(superAdmin, ["reports.export"]), true);

  const employee = {
    role: "employee",
    permissions: ["inventory.view", "stickers.create"],
  };
  assert.equal(hasPermission(employee, "inventory.view"), true);
  assert.equal(hasPermission(employee, "inventory.edit"), false);
  assert.equal(
    hasAnyPermission(employee, ["materials.view", "stickers.create"]),
    true,
  );
  assert.equal(
    hasAnyPermission(employee, ["materials.view", "reports.view"]),
    false,
  );
});

test("landing route follows permission order", () => {
  assert.equal(landingPathFor({ role: "super_admin", permissions: [] }), "/dashboard");
  assert.equal(landingPathFor({ role: "employee", permissions: ["stickers.view"] }), "/stickers");
  assert.equal(
    landingPathFor({ role: "employee", permissions: ["settings.view"] }),
    "/settings",
  );
  assert.equal(
    landingPathFor({ role: "admin", permissions: ["settings.view"] }),
    "/settings",
  );
  assert.equal(landingPathFor({ role: "employee", permissions: [] }), "/forbidden");
});

test("accounts management permissions are removed", () => {
  assert.equal(
    ALL_PERMISSIONS.some((permission) => permission.startsWith("accounts.")),
    false,
  );
});
