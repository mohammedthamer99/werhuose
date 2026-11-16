export type RawSearchParams = Record<
  string,
  string | string[] | undefined
>;

export function firstParam(
  params: RawSearchParams,
  key: string,
): string | undefined {
  const value = params[key];
  if (Array.isArray(value)) return value[0];
  return value ?? undefined;
}

export function pageParam(params: RawSearchParams): number {
  const value = Number(firstParam(params, "page") ?? 1);
  return Number.isFinite(value) && value >= 1 ? Math.floor(value) : 1;
}
