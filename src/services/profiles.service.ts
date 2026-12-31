import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { createAdminClient } from "@/lib/supabase/admin";

export async function listProfileOptions(): Promise<
  { id: string; full_name: string }[]
> {
  const supabase = await createAdminClient();
  return fetchAllRows((from, to) =>
    supabase
      .from("profile_directory")
      .select("id, full_name")
      .order("full_name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
  );
}
