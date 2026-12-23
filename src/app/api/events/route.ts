import { NextResponse } from "next/server";
import { getServiceClient, fetchAllRows } from "@/lib/supabase";
import { sendBulkEmail, eventAnnouncementHtml, isValidEmail } from "@/lib/email";
import { encodeSaleConfig, decodeSaleConfig } from "@/lib/saleConfig";
import { encodeTicketTypes, decodeTicketTypes, extractTicketTypeTag } from "@/lib/ticketTypes";
import { getArchiveThresholdDate } from "@/lib/eventExpiry";
import { decodePhoneField } from "@/lib/userPhone";

export async function GET() {
    const supabase = getServiceClient();
    const now = new Date().toISOString();

    // Auto-publish scheduled events whose publish_at has arrived
    await supabase
      .from("events")
      .update({ archived: false, publish_at: null })
      .eq("archived", true)
      .not("publish_at", "is", null)
      .lte("publish_at", now);

    // Auto-archive events after 05:00 Rome the day after the event
    // (e.g. Wednesday party → archived Thursday after 05:00, not at midnight)
    // Custom RRPP links keep their stub row when this happens — they just
    // stop resolving to an active event (see /api/custom-links) until the
    // admin reassigns that same link name to a new event.
    const archiveThreshold = getArchiveThresholdDate();
    await supabase
      .from("events")
      .update({ archived: true })
      .eq("archived", false)
      .lte("event_date_iso", archiveThreshold)
      .not("event_date_iso", "is", null);

    const { data, error } = await supabase
      .from("events")
      .select("*, reservations(status, guest_count, user_name)")
      .eq("archived", false)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Add reservation counts + decode sale config + ticket types from details
  // Also handle archive_at: if set and time has passed, archive the event
  const events = await Promise.all((data || []).map(async (e) => {
    const reservations = (e.reservations as { status: string; guest_count?: number; user_name?: string }[]) || [];
    // Real tickets sold: active/used only (excludes cancelled and VIP/link codes with guest_count 0)
    const validReservations = reservations.filter((r) => (r.status === "active" || r.status === "used") && (r.guest_count ?? 1) > 0);
    const ticketsSold = validReservations.reduce((sum, r) => sum + (r.guest_count ?? 1), 0);
    const decoded = decodeSaleConfig(e.details || "");
    const ttDecoded = decodeTicketTypes(decoded.details);
    // Auto-archive if archive_at is set and has passed
    if (decoded.archive_at && Date.now() >= new Date(decoded.archive_at).getTime()) {
      await supabase.from("events").update({ archived: true }).eq("id", e.id);
      return null; // will be filtered out
    }
    // Evento privato: no aparece en el listado público — solo accesible con
    // su link directo (ver /api/events/[id]).
    if (decoded.unlisted) return null;
    // Cuánto se vendió de cada tipo, para poder marcar "esaurito" por tipo
    // sin esperar a que la compra falle recién en el carrito.
    const typesWithSold = ttDecoded.types.map((tt) => ({
      ...tt,
      sold: validReservations
        .filter((r) => extractTicketTypeTag(r.user_name) === tt.name)
        .reduce((sum, r) => sum + (r.guest_count ?? 1), 0),
    }));
    return {
      ...e,
      details: ttDecoded.details,
      sale_start: decoded.sale_start,
      sale_end: decoded.sale_end,
      archive_at: decoded.archive_at,
      promo_group: decoded.promo_group,
      promo_free: decoded.promo_free,
      ticket_types: typesWithSold,
      reservations: undefined,
      reservation_total: reservations.length,
      reservation_used: reservations.filter((r) => r.status === "used").length,
      tickets_sold: ticketsSold,
      // max_tickets 0/null means unlimited (same convention as the booking limit check)
      sold_out: !!e.max_tickets && ticketsSold >= e.max_tickets,
    };
  }));

  return NextResponse.json(events.filter(Boolean));
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const supabase = getServiceClient();

    // Count only active (non-archived) events toward the 50 limit
    const { count } = await supabase
      .from("events")
      .select("*", { count: "exact", head: true })
      .eq("archived", false);

    if (count !== null && count >= 50) {
      return NextResponse.json({ error: "Maximum 50 active events reached" }, { status: 400 });
    }

    const baseInsert = {
      title: body.title,
      details: encodeSaleConfig(encodeTicketTypes(body.details || "", body.ticket_types || []), body.sale_start, body.sale_end, body.archive_at, body.promo_group ? parseInt(body.promo_group) : null, body.promo_free ? parseInt(body.promo_free) : null, !!body.unlisted),
      price: body.price || "free",
      flyer_url: body.flyer_url,
      flyer_ratio: body.flyer_ratio || "16:9",
      maps_url: body.maps_url || null,
      venue_name: body.venue_name || null,
      is_popular: body.is_popular || false,
      organizer: body.organizer || "Rumba Liguria",
      event_date: body.event_date || null,
      event_date_iso: body.event_date_iso || null,
      event_time: body.event_time || null,
      event_time_end: body.event_time_end || null,
      max_tickets: body.max_tickets ? parseInt(body.max_tickets) : null,
      max_per_person: body.max_per_person ? parseInt(body.max_per_person) : null,
      dress_code: body.dress_code || null,
      min_age: body.min_age ? parseInt(body.min_age) : null,
      publish_at: body.publish_at || null,
      archived: body.publish_at ? true : false,
    };

    const { data, error } = await supabase.from("events").insert(baseInsert).select().single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    // If notifyUsers flag set, send emails to all registered users
      if (body.notifyUsers) {
        const origin = req.headers.get("origin") || "";
      const siteUrl = origin || process.env.NEXT_PUBLIC_SITE_URL || "https://rumbaliguria.com";

      const { data: users } = await fetchAllRows((from, to) =>
        supabase.from("users").select("email, phone").range(from, to)
      );
      // I turisti sono già andati via dopo la loro unica serata: non ha senso
      // avvisarli di eventi futuri, e si risparmiano email inutili.
      const localUsers = (users || []).filter((u) => decodePhoneField(u.phone).userType !== "TURISTA");
      if (localUsers.length > 0) {
        const html = eventAnnouncementHtml({
          title: data.title,
          details: data.details,
          price: data.price,
          flyer_url: data.flyer_url,
          siteUrl,
        });
        const emails = Array.from(new Set(localUsers.map((u) => u.email?.trim().toLowerCase()).filter(isValidEmail)));
        for (let i = 0; i < emails.length; i += 50) {
          await sendBulkEmail({
            recipients: emails.slice(i, i + 50),
            subject: `🎉 Nuovo Evento: ${data.title}`,
            html,
          });
        }
      }
    }

    const decoded = decodeSaleConfig(data.details || "");
    return NextResponse.json({ ...data, details: decoded.details, sale_start: decoded.sale_start, sale_end: decoded.sale_end, archive_at: decoded.archive_at, promo_group: decoded.promo_group, promo_free: decoded.promo_free, unlisted: decoded.unlisted });
  } catch {
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
