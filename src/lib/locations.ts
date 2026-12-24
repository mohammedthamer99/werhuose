export const WAREHOUSE_ROWS = [
  "A",
  "B",
  "C",
  "D",
  "E",
  "F",
  "G",
  "H",
  "J",
  "K",
] as const;

export type WarehouseRow = (typeof WAREHOUSE_ROWS)[number];

export const POSITIONS_PER_ROW = 54;

export const MAX_LEVELS = 5;

const ROW_LEVEL_LIMITS: Partial<Record<WarehouseRow, number>> = {
  A: 4,
  K: 4,
};

export function maxLevelForRow(row: string): number {
  return isWarehouseRow(row) ? (ROW_LEVEL_LIMITS[row] ?? MAX_LEVELS) : MAX_LEVELS;
}

export function levelCount(row?: string): number {
  return row ? maxLevelForRow(row) : MAX_LEVELS;
}

export const TOTAL_LOCATIONS = WAREHOUSE_ROWS.reduce(
  (total, row) => total + POSITIONS_PER_ROW * maxLevelForRow(row),
  0,
);

export function isWarehouseRow(value: string): value is WarehouseRow {
  return (WAREHOUSE_ROWS as readonly string[]).includes(value);
}

export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function buildLocation(
  row: string,
  position: number,
  level: number,
): string {
  return `${row}-${pad2(position)}-${pad2(level)}`;
}

export type ParsedLocation = {
  row: WarehouseRow;
  position: number;
  level: number;
  code: string;
};

export function parseLocation(code: string): ParsedLocation | null {
  const match = /^([A-K])-(\d{1,2})-(\d{1,2})$/.exec(code.trim().toUpperCase());
  if (!match) return null;

  const row = match[1];
  const position = Number(match[2]);
  const level = Number(match[3]);

  if (!isWarehouseRow(row)) return null;
  if (!Number.isInteger(position) || position < 1 || position > POSITIONS_PER_ROW) {
    return null;
  }
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > maxLevelForRow(row)
  ) {
    return null;
  }

  return {
    row,
    position,
    level,
    code: buildLocation(row, position, level),
  };
}

export function isValidLocation(row: string, position: number, level: number) {
  if (!isWarehouseRow(row)) return false;
  if (!Number.isInteger(position) || position < 1 || position > POSITIONS_PER_ROW) {
    return false;
  }
  return (
    Number.isInteger(level) &&
    level >= 1 &&
    level <= maxLevelForRow(row)
  );
}
