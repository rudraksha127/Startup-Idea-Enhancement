import { NextResponse } from "next/server";

/**
 * AgencyOS never sends outreach. Messages are drafted and approved under /api/outreach/messages;
 * the founder sends an approved message from their own email or WhatsApp and marks it sent.
 */
export async function POST() {
  return NextResponse.json(
    {
      error: "AgencyOS does not send messages. Draft one in Outreach, get it approved, send it yourself, then mark it sent.",
      code: "SENDING_NOT_AVAILABLE",
    },
    { status: 501 }
  );
}
