export type ScannerField = {
  value: string | null;
  confidence: number;
  source: string;
  raw?: string | null;
  matched?: boolean;
};

export type ScannerCatalog = {
  source: "pallet" | "piece";
  id: string;
  item_name: string;
  batch_code: string | null;
  expiry_date: string | null;
  company_name: string | null;
  location_code: string | null;
};

export type ScannerCandidate = {
  item_name: string;
  score: number;
};

export type ScannerBarcode = {
  format: string;
  text: string;
  gtin: string | null;
  batch: string | null;
  expiry: string | null;
  serial: string | null;
  confidence: number;
};

export type ScannerResult = {
  hint: "name" | "batch" | "expiry" | null;
  medicine_name: ScannerField;
  batch_code: ScannerField;
  expiry_date: ScannerField;
  gtin: ScannerField;
  catalog: ScannerCatalog | null;
  candidates: ScannerCandidate[];
  barcodes: ScannerBarcode[];
  ocr: {
    line_count: number;
    top_lines: { text: string; confidence: number }[];
  };
  warnings: string[];
  elapsed_ms: number;
};
