import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { sendBulkEmail, prizeNotificationHtml, importantNoticeHtml, isValidEmail } from "@/lib/email";
import { decodePhoneField } from "@/lib/userPhone";

// Premio por evento: el admin elige a alguien de su lista de Utenti (ya
// registrado o con tessera) y le asigna un regalo para un evento puntual —
// no hace falta que esa persona ya haya reservado para esa fiesta. Queda
// guardado por email; se "entrega" solo cuando se la escanea (QR o tessera)
// en ese mismo evento — ver /api/admin/prizes/match.
export async function GET(req: NextRequest) {
  const supabase = getServiceClient();
  const eventId = req.nextUrl.searchParams.get("event_id");

  let query = supabase
    .from("prizes")
    .select("*, events(title)")
    .order("created_at", { ascending: false });
  if (eventId) query = query.eq("event_id", eventId);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

const DEFAULT_EXPIRY_MS = 24 * 60 * 60 * 1000;

// Dos tipos de mensaje, ambos pueden ir a una persona, a una categoría
// (Erasmus/Universitario/Altro) o a todos — ver el selector en el panel.
// "regalo" sigue igual que siempre (atado a un evento, caduca, se entrega
// al escanear). "aviso" es un correo directo, sin evento ni caducidad.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const { event_id, description, photo_url, expires_at } = body;
  const type: "regalo" | "aviso" = body.type === "aviso" ? "aviso" : "regalo";

  // Acepta "email" (una sola, como antes) o "recipients" (varias).
  const rawRecipients: string[] = Array.isArray(body.recipients)
    ? body.recipients
    : body.email
    ? [body.email]
    : [];
  const recipients = Array.from(new Set(rawRecipients.map((e) => String(e).trim().toLowerCase()).filter(isValidEmail)));

  const cleanDescription = String(description || "").trim();
  if (recipients.length === 0) return NextResponse.json({ error: "Seleziona almeno un destinatario" }, { status: 400 });
  if (!cleanDescription) return NextResponse.json({ error: type === "aviso" ? "Scrivi il messaggio" : "Scrivi cosa ha vinto" }, { status: 400 });
  if (type === "regalo" && !event_id) return NextResponse.json({ error: "Evento richiesto" }, { status: 400 });

  const supabase = getServiceClient();

  let event: { title: string } | null = null;
  if (event_id) {
    const { data } = await supabase.from("events").select("title").eq("id", event_id).single();
    if (!data) return NextResponse.json({ error: "Evento non trovato" }, { status: 404 });
    event = data;
  }

  // Si no se pone una fecha a mano, caduca a las 24 horas de creado — solo
  // tiene sentido para un regalo, un aviso no caduca.
  const expiresAtIso = type === "regalo"
    ? (expires_at ? new Date(expires_at).toISOString() : new Date(Date.now() + DEFAULT_EXPIRY_MS).toISOString())
    : null;

  const rows = recipients.map((email) => ({
    event_id: event_id || null,
    email,
    description: cleanDescription,
    photo_url: photo_url || null,
    expires_at: expiresAtIso,
    type,
  }));
  const { data: inserted, error } = await supabase.from("prizes").insert(rows).select();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const expiresLabel = expiresAtIso ? new Date(expiresAtIso).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Rome" }) : null;
  const html = type === "regalo"
    ? prizeNotificationHtml({ eventTitle: event?.title || "", description: cleanDescription, photoUrl: photo_url || null, expiresLabel })
    : importantNoticeHtml({ message: cleanDescription, photoUrl: photo_url || null });
  const subject = type === "regalo" ? `🎁 Hai vinto un regalo per ${event?.title}` : "📢 Avviso importante — Rumba Liguria";

  // El contenido es igual para todos los destinatarios — se manda en
  // lotes, individual a cada uno (no CCO), igual que el aviso de evento
  // nuevo: si un lote falla por lo que sea, se manda uno por uno dentro
  // de ese lote para no perder a los demás.
  let sent = 0;
  for (let i = 0; i < recipients.length; i += 50) {
    const batch = recipients.slice(i, i + 50);
    try {
      const result = await sendBulkEmail({ recipients: batch, subject, html });
      sent += result.sent;
    } catch (err) {
      console.error("Prize/notice email batch failed", err);
    }
  }

  // El link de WhatsApp solo tiene sentido para una sola persona — se
  // busca primero en Utenti (ya registrado), y si no, en la tessera
  // (alguien que solo tiene tessera guarda su teléfono ahí, no en la cuenta).
  let phone: string | null = null;
  if (recipients.length === 1) {
    const email = recipients[0];
    const { data: user } = await supabase.from("users").select("phone").eq("email", email).maybeSingle();
    phone = user?.phone ? decodePhoneField(user.phone).phone : null;
    if (!phone) {
      const { data: card } = await supabase.from("client_cards").select("phone").eq("email", email).maybeSingle();
      phone = card?.phone || null;
    }
  }

  return NextResponse.json({
    sent,
    total: recipients.length,
    event_title: event?.title || null,
    expires_at: expiresAtIso,
    phone,
    prize: inserted?.[0] || null,
  });
}
