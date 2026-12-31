import { getSessionUser } from "@/lib/auth";
import { assertSessionUser } from "@/lib/auth/guard-core";
import { createRawAdminClient } from "./admin-raw";

export async function createAdminClient(options: { audit?: boolean } = {}) {
  assertSessionUser(await getSessionUser());
  return createRawAdminClient({ audit: options.audit !== false });
}
