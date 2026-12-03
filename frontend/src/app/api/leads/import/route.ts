import { NextRequest, NextResponse } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

const MAX_BYTES = 2 * 1024 * 1024;

/**
 * CSV import. Accepts multipart (`file` or `csv`) from the import modal, or JSON `{ csv, source? }`,
 * and forwards JSON to Express, which parses, validates and deduplicates every row.
 */
export async function POST(req: NextRequest) {
  let csv = "";
  let source: string | undefined;
  const type = req.headers.get("content-type") || "";
  try {
    if (type.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      const text = form.get("csv");
      if (file instanceof File) {
        if (file.size > MAX_BYTES) return NextResponse.json({ error: "CSV is larger than 2 MB" }, { status: 413 });
        csv = await file.text();
      } else if (typeof text === "string") {
        csv = text;
      }
      const s = form.get("source");
      if (typeof s === "string" && s.trim()) source = s.trim();
    } else {
      const body = await req.json();
      csv = typeof body?.csv === "string" ? body.csv : "";
      source = typeof body?.source === "string" ? body.source : undefined;
    }
  } catch {
    return NextResponse.json({ error: "Could not read the upload" }, { status: 400 });
  }
  if (!csv.trim()) return NextResponse.json({ error: "No CSV file or text provided" }, { status: 400 });

  return proxyToExpress(req, {
    path: "/leads/import",
    rawBody: JSON.stringify({ csv, source }),
    headers: { "content-type": "application/json" },
    timeoutMs: 60_000,
  });
}
