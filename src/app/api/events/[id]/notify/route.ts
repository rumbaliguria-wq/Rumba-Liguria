import { NextRequest, NextResponse } from "next/server";
import { getServiceClient, fetchAllRows } from "@/lib/supabase";
import { sendEmail, eventAnnouncementHtml } from "@/lib/email";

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
      supabase.from("users").select("email").range(from, to)
    );

    if (!users || users.length === 0) {
      return NextResponse.json({ sent: 0 });
    }

    const siteUrl = req.headers.get("origin") || process.env.NEXT_PUBLIC_SITE_URL || "https://rumbaliguria.com";

    const html = eventAnnouncementHtml({
      title: event.title,
      details: event.details,
      price: event.price,
      flyer_url: event.flyer_url,
      siteUrl,
    });

    // Resend rechaza la tanda COMPLETA si un solo email no tiene formato
    // válido — y hay cuentas viejas con datos mal cargados (sin "@", con
    // espacios, nombres en vez de email). Se filtran antes de mandar para
    // que una sola mala no le impida llegar al resto.
    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const emails = users
      .map((u) => u.email?.trim())
      .filter((e): e is string => !!e && EMAIL_RE.test(e));
    const skipped = users.length - emails.length;

    // Send in batches of 50 (Resend limit per call)
    let sent = 0;
    for (let i = 0; i < emails.length; i += 50) {
      const batch = emails.slice(i, i + 50);
      await sendEmail({ to: batch, subject: `🎉 Nuovo Evento: ${event.title}`, html });
      sent += batch.length;
    }

    return NextResponse.json({ sent, skipped });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
