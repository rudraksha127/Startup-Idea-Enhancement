import { NextResponse } from "next/server";

/**
 * Sending outreach is deliberately unavailable. It returns once the suppression list, approval
 * queue and dry-run send log exist (Increment 5); until then nothing in the app can send.
 */
export async function POST() {
  return NextResponse.json(
    { error: "Sending outreach is not available yet. Drafts and an approval queue come first.", code: "NOT_AVAILABLE" },
    { status: 501 }
  );
}
