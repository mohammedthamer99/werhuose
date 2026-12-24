const SUPABASE_PAGE_SIZE = 3000;
const MAX_ATTEMPTS = 2;

/**
 * Fetches all rows from a Supabase query in batches to bypass
 * PostgREST's response row cap (default 1000 rows).
 *
 * Advances by the number of rows actually returned instead of assuming a
 * fixed page size, so it also works when the server caps pages lower than
 * 1000. Pass `maxRows` to stop once enough rows were collected.
 */
export async function fetchAllRows<T>(
  fetchPage: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: unknown }>,
  maxRows?: number,
): Promise<T[]> {
  const limit =
    maxRows === undefined || maxRows === null
      ? Number.POSITIVE_INFINITY
      : Math.max(0, Math.floor(maxRows));
  const all: T[] = [];
  let from = 0;

  while (all.length < limit) {
    const remaining =
      limit === Number.POSITIVE_INFINITY
        ? SUPABASE_PAGE_SIZE
        : Math.min(SUPABASE_PAGE_SIZE, limit - all.length);
    const to = from + remaining - 1;

    let data: T[] | null = null;
    let failed = false;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const result = await fetchPage(from, to);
      if (!result.error && result.data) {
        data = result.data;
        failed = false;
        break;
      }
      failed = true;
      if (result.error) {
        console.warn(
          `fetchAllRows page error (from=${from}, to=${to}, attempt=${attempt}):`,
          result.error,
        );
      }
    }

    if (failed || !data || data.length === 0) {
      break;
    }

    all.push(...data.slice(0, remaining));
    from += data.length;
  }

  return all;
}
