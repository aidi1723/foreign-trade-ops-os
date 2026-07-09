import { NextResponse } from "next/server";

import { getExecutorAuditOverview } from "@/lib/server/executor-audit-store";
import { rejectUnauthorizedLocalApiRequest } from "@/lib/server/api-security";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const forbidden = rejectUnauthorizedLocalApiRequest(req);
  if (forbidden) return forbidden;

  try {
    const overview = await getExecutorAuditOverview();
    return NextResponse.json(
      { ok: true, data: { overview } },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unable to load executor health overview.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
