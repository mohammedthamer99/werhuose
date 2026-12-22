const SUPABASE_PAGE_SIZE = 1000;

/**
 * Fetches all rows from a Supabase query in batches of 1000
 * to bypass PostgREST's default 1000-row response limit.
 */
export async function fetchAllRows<T>(
  fetchPage: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const all: T[] = [];
  let from = 0;

  while (true) {
    const to = from + SUPABASE_PAGE_SIZE - 1;
    const { data, error } = await fetchPage(from, to);
    if (error || !data || data.length === 0) {
      break;
    }
    all.push(...data);
    if (data.length < SUPABASE_PAGE_SIZE) {
      break;
    }
    from += SUPABASE_PAGE_SIZE;
  }

  return all;
}
