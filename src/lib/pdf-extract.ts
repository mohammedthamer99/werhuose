import "server-only";

export type PdfExtractResult = {
  text: string;
  pages: number;
  method: "pdf_text";
  warning?: string;
  reliable: boolean;
  quality: number;
};

function scoreTextQuality(text: string): number {
  const t = (text || "").trim();
  if (!t) return 0;
  const total = t.length;
  const good = (t.match(/[\p{L}\p{N}\s.,:;\/()\-_%+]/gu) ?? []).length;
  const replacement = (t.match(/\uFFFD/g) ?? []).length;
  const control = (t.match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g) ?? []).length;
  // Common mojibake / broken font-decoding chars seen in bad PDF extraction
  const weird = (t.match(/[ÃÂÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖ×ØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõö÷øùúûüýþÿŒœŠšŸŽžƒˆ˜–—‚„†‡•…‰‹›€™]/g) ?? []).length;
  const latinExtNoise = (t.match(/[¤¥¦§¨©ª«¬®¯°±²³´µ¶·¸¹º»¼½¾¿]/g) ?? []).length;
  const arabic = (t.match(/[\u0600-\u06FF]/g) ?? []).length;
  const latinWords = (t.match(/[A-Za-z]{2,}/g) ?? []).length;
  const digits = (t.match(/[0-9\u0660-\u0669]/g) ?? []).length;
  const hasUsefulTokens = (arabic + digits) > 5 || latinWords > 3;
  const noiseRatio = (replacement + control + weird + latinExtNoise) / Math.max(1, total);
  const goodRatio = good / Math.max(1, total);
  let score = goodRatio - noiseRatio * 1.5 - (replacement * 2) / Math.max(1, total);
  if (!hasUsefulTokens) score -= 0.2;
  return Math.max(0, Math.min(1, score));
}

export function isPdfTextReliable(text: string): { reliable: boolean; score: number; reason?: string } {
  const t = (text || "").trim();
  if (!t) return { reliable: false, score: 0, reason: "empty" };
  const score = scoreTextQuality(t);
  const compact = t.replace(/\s+/g, "");
  const replacement = (t.match(/\uFFFD/g) ?? []).length;
  const weird = (t.match(/[ÃÂÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖ×ØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõö÷øùúûüýþÿ¤¥¦§¨©ª«¬®¯°±²³´µ¶·¸¹º»¼½¾¿]/g) ?? []).length;
  const noiseRatio = (replacement + weird) / Math.max(1, compact.length);
  const arabic = (t.match(/[\u0600-\u06FF]/g) ?? []).length;
  const latinWords = (t.match(/[A-Za-z]{2,}/g) ?? []).length;
  const digits = (t.match(/[0-9\u0660-\u0669]/g) ?? []).length;
  const useful = arabic + digits + latinWords * 2;
  if (replacement > 0 && arabic === 0) return { reliable: false, score, reason: "replacement_chars" };
  if (noiseRatio > 0.18) return { reliable: false, score, reason: "noisy" };
  if (score < 0.55) return { reliable: false, score, reason: "low_score" };
  if (useful < 10) return { reliable: false, score, reason: "not_useful" };
  return { reliable: true, score };
}

function reverseArabicVisualRuns(line: string): string {
  // Reverse Arabic-script tokens/runs when text appears in visual order (common in broken PDF glyph streams).
  const hasArabic = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(line);
  if (!hasArabic) return line;
  // If Arabic letters are mostly separated by spaces (glyph-by-glyph), collapse them first.
  const compactGlyphs = line.replace(/([\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF])\s+(?=[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF](?:\s|$))/g, "$1");
  const source = compactGlyphs;
  // Reverse each contiguous Arabic/presentation run to convert visual -> logical.
  return source.replace(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF\u064B-\u0652\u0670\u0640]+/g, (m) => Array.from(m).reverse().join(""));
}

function normalizeExtractedText(text: string): string {
  const normalized = text
    .replace(/\u0000/g, " ")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return normalized
    .split("\n")
    .map((line) => reverseArabicVisualRuns(line))
    .join("\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function extractPdfText(bytes: Uint8Array): Promise<PdfExtractResult> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");

  // Disable worker in serverless/node runtime; parse in-process.
  type PDFDocument = { numPages: number; getPage: (n: number) => Promise<{ getTextContent: (o: unknown) => Promise<{ items?: unknown[] }> }>; destroy: () => Promise<void> };
  const lib = pdfjs as unknown as {
    getDocument: (src: unknown) => { promise: Promise<PDFDocument> };
    GlobalWorkerOptions?: { workerSrc?: string };
  };
  // pdfjs v4 still validates workerSrc even when disableWorker is true in some runtimes.
  if (lib.GlobalWorkerOptions) {
    try {
      const { createRequire } = await import("node:module");
      lib.GlobalWorkerOptions.workerSrc = createRequire(import.meta.url)("pdfjs-dist/legacy/build/pdf.worker.mjs");
    } catch {
      // safe fallback for bundlers that resolve this as URL/string
      lib.GlobalWorkerOptions.workerSrc = "pdfjs-dist/legacy/build/pdf.worker.mjs";
    }
  }
  const loadingTask = lib.getDocument({
    data: bytes,
    disableWorker: true,
    useSystemFonts: true,
    isEvalSupported: false,
  });
  const doc = await loadingTask.promise;
  try {
    const pageTexts: string[] = [];
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent({ includeMarkedContent: false });
      const items = (content.items ?? []) as Array<{ str?: string; hasEOL?: boolean; transform?: number[] }>;

      // Group by line using Y coordinate to preserve table rows better.
      const lines: Array<{ y: number; x: number; str: string; w: number }[]> = [];
      const tolerance = 3;
      for (const item of items) {
        const raw = String(item.str ?? "").replace(/\u00A0/g, " ").replace(/\s+/g, " ").trim();
        if (!raw) continue;
        const tr = Array.isArray(item.transform) ? item.transform : [];
        const x = Number(tr[4] ?? 0);
        const y = Number(tr[5] ?? 0);
        const w = Number((item as { width?: number }).width ?? 0);
        let line = lines.find((l) => Math.abs((l[0]?.y ?? y) - y) <= tolerance);
        if (!line) {
          line = [];
          lines.push(line);
        }
        line.push({ y, x, str: raw, w });
        if ((item as { hasEOL?: boolean }).hasEOL) {
          lines.push([{ y: y - 99999, x: 0, str: "", w: 0 }]);
        }
      }

      const joinLine = (line: Array<{ x: number; str: string; w: number }>) => {
        const parts = line.sort((a, b) => a.x - b.x);
        let out = "";
        for (let i = 0; i < parts.length; i++) {
          const cur = parts[i];
          const prev = parts[i - 1];
          if (!prev) {
            out += cur.str;
            continue;
          }
          const gap = cur.x - (prev.x + (prev.w || 0));
          const prevChar = prev.str.slice(-1);
          const curChar = cur.str[0] || "";
          const prevIsArabic = /[\u0600-\u06FF]/.test(prevChar);
          const curIsArabic = /[\u0600-\u06FF]/.test(curChar);
          const prevIsSingleArabic = prevIsArabic && prev.str.length === 1;
          const curIsSingleArabic = curIsArabic && cur.str.length === 1;
          // Arabic PDF fonts are often emitted as single glyphs; join them into words.
          if (prevIsArabic && curIsArabic) {
            if (prevIsSingleArabic || curIsSingleArabic) {
              if (gap > 5) out += " ";
              // else join directly
            } else {
              out += gap > 2.5 ? " " : " ";
            }
          } else if (/[\u0600-\u06FF0-9A-Za-z]/.test(prevChar) && /[\u0600-\u06FF0-9A-Za-z]/.test(curChar)) {
            out += gap > 2.5 ? " " : "";
          } else {
            out += gap > 2 ? " " : "";
          }
          out += cur.str;
        }
        return out.replace(/\s+/g, " ").trim();
      };

      const ordered = lines
        .filter((l) => l.some((p) => p.str))
        .sort((a, b) => (b[0]?.y ?? 0) - (a[0]?.y ?? 0))
        .map((line) => joinLine(line))
        .filter(Boolean);

      // Fallback: plain join but repair split Arabic glyphs
      const plainRaw = items.map((i) => String((i as {str?:string}).str ?? "")).join(" ").replace(/\s+/g, " ").trim();
      const plain = plainRaw
        .replace(/([\u0600-\u06FF])\s+(?=[\u0600-\u06FF](?:\s|$))/g, "$1")
        .replace(/([\u0600-\u06FF])\s+(?=[\u0600-\u06FF])/g, "$1");
      const chosen = ordered.join("\n").trim();
      pageTexts.push(chosen || plain);
    }

    const text = normalizeExtractedText(pageTexts.filter(Boolean).join("\n"));
    const quality = isPdfTextReliable(text);
    const compact = text.replace(/\s+/g, "");
    let warning: string | undefined;
    if (!compact) {
      warning = "لم يتم العثور على نص قابل للقراءة داخل PDF. قد تكون الفاتورة ممسوحة ضوئياً؛ ارفعها كصورة واضحة (JPG/PNG) ليتم OCR أو أدخل الأسطر يدوياً.";
    } else if (!quality.reliable) {
      warning = "تم استخراج نص من PDF لكنه يبدو مشوهاً/غير قابل للقراءة (ترميز أو خطوط مضمّنة بدون ToUnicode). لم يتم اعتماد هذه النتائج. الحل: ارفع الفاتورة كصورة واضحة (JPG/PNG) لاستخراجها بـ OCR، أو أدخل الأسطر يدوياً.";
    }
    return { text, pages: doc.numPages, method: "pdf_text", warning, reliable: quality.reliable, quality: quality.score };
  } finally {
    await doc.destroy();
  }
}
