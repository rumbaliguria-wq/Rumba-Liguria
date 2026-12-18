import { NextRequest, NextResponse } from "next/server";
import { getServiceClient, fetchAllRows } from "@/lib/supabase";
import { sendEmail, cardDeactivatedHtml, cardDeactivatedSubject } from "@/lib/email";
import { decodePhoneField } from "@/lib/userPhone";
import { isEventExpired } from "@/lib/eventExpiry";

const NOSHOW_REASON =
  "Tu tarjeta ha sido desactivada por realizar reservas y no asistir a los eventos sin previo aviso.\n\n" +
  "Podrás seguir asistiendo a nuestras fiestas, pero deberás abonar el precio de entrada habitual, sin ningún beneficio especial, hasta que se reactive tu tarjeta.\n\n" +
  "Esperamos que, en adelante, hagas un uso responsable de las reservas y respetes las normas de nuestra organización para no poner en riesgo las ventajas y ofertas exclusivas destinadas a los estudiantes Erasmus.\n\n" +
  "Gracias por tu comprensión.";

// Corre sola una vez al día (ver vercel.json). Busca reservas ligadas a una
// tessera, de un evento que ya terminó (misma regla de las 5am que ya usa
// el resto del sitio), que nunca se escanearon en la puerta — y si esa
// persona es ERASMUS, le desactiva la tarjeta sola, con el mismo aviso y
// correo que ya se manda cuando lo hace un admin a mano.
//
// Cada reserva se marca como "revisada" (noshow_checked_at) apenas se la
// procesa, sin importar el resultado — así nunca se vuelve a mirar, y si
// el admin reactiva la tarjeta después, esta falta vieja no la vuelve a
// bloquear sola.
// Interruptor de emergencia: el 18/12/2026 esto bloqueó gente que sí había
// venido (la noche se registró bajo dos eventos distintos y el escaneo no
// coincidía con la reserva). Apagado hasta revisar bien la causa real —
// no lo reactives sin arreglar antes el motivo de fondo.
const DISABLED = true;

export async function GET(req: NextRequest) {
  if (DISABLED) {
    return NextResponse.json({ error: "Desactivado temporalmente" }, { status: 503 });
  }

  const authHeader = req.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  }

  const supabase = getServiceClient();

  const { data: candidates, error } = await fetchAllRows((from, to) =>
    supabase
      .from("reservations")
      .select("id, card_id, events(event_date_iso)")
      .not("card_id", "is", null)
      .eq("status", "active")
      .is("noshow_checked_at", null)
      .range(from, to)
  );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  let checked = 0;
  let blocked = 0;

  for (const r of candidates) {
    const ev = Array.isArray(r.events) ? r.events[0] : r.events;
    const eventDateIso = (ev as { event_date_iso?: string } | null)?.event_date_iso;
    if (!eventDateIso || !isEventExpired(eventDateIso)) continue;

    checked++;

    try {
      const { data: card } = await supabase
        .from("client_cards")
        .select("id, email, full_name, active, inactive_reason, language")
        .eq("id", r.card_id)
        .maybeSingle();

      if (card?.active) {
        const { data: user } = await supabase
          .from("users")
          .select("phone")
          .ilike("email", card.email || "")
          .maybeSingle();
        const userType = decodePhoneField(user?.phone ?? null).userType;

        if (userType === "ERASMUS") {
          await supabase
            .from("client_cards")
            .update({ active: false, inactive_reason: NOSHOW_REASON })
            .eq("id", card.id);
          blocked++;

          if (card.email) {
            const lang = (["it", "es", "en"].includes(card.language) ? card.language : "it") as "it" | "es" | "en";
            try {
              await sendEmail({
                to: card.email,
                subject: cardDeactivatedSubject(lang),
                html: cardDeactivatedHtml({ fullName: card.full_name, reason: NOSHOW_REASON, lang }),
              });
            } catch (emailError) {
              console.error("Auto-deactivation email failed:", emailError);
            }
          }
        }
      }
    } catch (err) {
      console.error("Noshow check failed for reservation", r.id, err);
    }

    await supabase.from("reservations").update({ noshow_checked_at: new Date().toISOString() }).eq("id", r.id);
  }

  return NextResponse.json({ checked, blocked });
}
