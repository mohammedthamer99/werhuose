import { createClient } from "@/lib/supabase/server";

export async function listProfileOptions(): Promise<
  { id: string; full_name: string }[]
> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("profile_directory")
      .select("id, full_name")
      .order("full_name", { ascending: true });

    if (error) return [];
    return data ?? [];
  } catch {
    return [];
  }
}
