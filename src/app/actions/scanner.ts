"use server";

import { warehouseUpload } from "@/lib/api/warehouse";
import { getActionUser } from "@/lib/auth";
import type { ActionResult } from "@/types/domain";
import type { ScannerResult } from "@/types/scanner";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export async function analyzeMedicineImageAction(
  formData: FormData,
): Promise<ActionResult<ScannerResult>> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };

  const image = formData.get("image");
  if (!(image instanceof File) || image.size === 0) {
    return { ok: false, message: "أرسل صورة الدواء أولاً." };
  }
  if (!image.type.startsWith("image/")) {
    return { ok: false, message: "الملف المرسل ليس صورة." };
  }
  if (image.size > MAX_IMAGE_BYTES) {
    return { ok: false, message: "حجم الصورة أكبر من الحد المسموح." };
  }

  const body = new FormData();
  body.set("image", image, image.name || "scan.jpg");
  const hint = formData.get("hint");
  if (typeof hint === "string" && hint.trim()) {
    body.set("hint", hint);
  }

  const result = await warehouseUpload<ScannerResult>(
    "/api/scanner/analyze/",
    body,
  );
  if (!result.ok) return { ok: false, message: result.message };

  return { ok: true, data: result.data };
}
