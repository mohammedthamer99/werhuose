export function getAdminPinHash(): string | null {
  const hash = process.env.ADMIN_PIN_HASH?.trim();
  if (!hash || !hash.startsWith("$argon2id$")) return null;
  return hash;
}

export function isAdminAuthConfigured(): boolean {
  return Boolean(
    getAdminPinHash() &&
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
}
