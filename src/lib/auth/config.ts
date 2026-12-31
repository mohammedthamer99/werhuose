export function getAdminPinHash(): string | null {
  const hash = process.env.ADMIN_PIN_HASH?.trim();
  if (!hash || !hash.startsWith("$argon2id$")) return null;
  return hash;
}

export function getAuthIpHashSecret(): string | null {
  const secret = process.env.AUTH_IP_HASH_SECRET?.trim();
  if (!secret || secret.length < 32) return null;
  return secret;
}

export function isAdminAuthConfigured(): boolean {
  return Boolean(
    getAdminPinHash() &&
      getAuthIpHashSecret() &&
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
}
