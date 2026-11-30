import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/types/domain";

export async function listProfiles(): Promise<Profile[]> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("profiles")
      .select("id, full_name, role, created_at, updated_at")
      .order("created_at", { ascending: true });

    if (error) return [];
    return data ?? [];
  } catch {
    return [];
  }
}

export async function listProfileOptions(): Promise<
  { id: string; full_name: string }[]
> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("profiles")
      .select("id, full_name")
      .order("full_name", { ascending: true });

    if (error) return [];
    return data ?? [];
  } catch {
    return [];
  }
}
