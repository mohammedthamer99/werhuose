import { listUsers, type AdminUser } from "@/lib/api/auth";
import { getAccessToken } from "@/lib/auth";
import type { Profile } from "@/types/domain";

function toProfile(user: AdminUser): Profile {
  return {
    id: user.id,
    full_name: user.full_name,
    role: user.role,
    created_at: user.created_at,
    updated_at: user.updated_at,
  };
}

async function fetchProfiles(): Promise<Profile[]> {
  const accessToken = await getAccessToken();
  if (!accessToken) return [];

  const result = await listUsers(accessToken);
  if (!result.ok) throw new Error(result.message);

  return result.data.map(toProfile);
}

export async function listProfiles(): Promise<Profile[]> {
  return fetchProfiles();
}

export async function listProfileOptions(): Promise<
  { id: string; full_name: string }[]
> {
  const profiles = await fetchProfiles();
  return profiles
    .map((profile) => ({ id: profile.id, full_name: profile.full_name }))
    .sort((left, right) => left.full_name.localeCompare(right.full_name, "ar"));
}
