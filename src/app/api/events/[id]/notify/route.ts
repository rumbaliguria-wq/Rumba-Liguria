import { NextRequest, NextResponse } from "next/server";
import { getServiceClient, fetchAllRows } from "@/lib/supabase";
import { sendBulkEmail, eventAnnouncementHtml, isValidEmail } from "@/lib/email";
import { decodePhoneField } from "@/lib/userPhone";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const supabase = getServiceClient();

    // Get event
    const { data: event } = await supabase
      .from("events")
      .select("*")
      .eq("id", id)
      .single();

    if (!event) return NextResponse.json({ error: "Event not found" }, { status: 404 });

    // Get all users with emails
    const { data: users } = await fetchAllRows((from, to) =>
      supabase.from("users").select("email, phone").range(from, to)
    );

    if (!users || users.length === 0) {
      return NextResponse.json({ sent: 0 });
    }

    // I turisti sono già andati via dopo la loro unica serata: non ha senso
    // avvisarli di eventi futuri, e si risparmiano email inutili.
    const localUsers = users.filter((u) => decodePhoneField(u.phone).userType !== "TURISTA");

    const siteUrl = req.headers.get("origin") || process.env.NEXT_PUBLIC_SITE_URL || "https://rumbaliguria.com";

    const html = eventAnnouncementHtml({
      title: event.title,
      details: event.details,
      price: event.price,
      flyer_url: event.flyer_url,
      siteUrl,
    });

    const emails = Array.from(new Set(localUsers.map((u) => u.email?.trim().toLowerCase()).filter(isValidEmail)));
    const skipped = localUsers.length - emails.length;

    // Send in batches of 50 (Resend limit per call)
    let sent = 0;
    const failed: string[] = [];
    for (let i = 0; i < emails.length; i += 50) {
      const batch = emails.slice(i, i + 50);
      const result = await sendBulkEmail({ recipients: batch, subject: `🎉 Nuovo Evento: ${event.title}`, html });
      sent += result.sent;
      failed.push(...result.failed);
    }

    return NextResponse.json({ sent, skipped: skipped + failed.length, failed });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
