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
// El 18/12/2026 esto bloqueó gente que SÍ había venido: esa noche el
// escáner quedó seleccionado en el evento de la noche anterior, así que
// el escaneo real quedó guardado bajo otro event_id y no coincidía con la
// reserva. Para que no se repita, antes de dar por faltada a una reserva
// se revisa si esa tessera se escaneó en CUALQUIER evento dentro de la
// ventana de un día antes/después — si aparece, se da por asistida de
// verdad (y de paso se corrige el estado de la reserva), sin bloquear.
//
// Cada reserva se marca como "revisada" (noshow_checked_at) apenas se la
// procesa, sin importar el resultado — así nunca se vuelve a mirar, y si
// el admin reactiva la tarjeta después, esta falta vieja no la vuelve a
// bloquear sola.
async function attendedNearby(
  supabase: ReturnType<typeof getServiceClient>,
  cardId: string,
  eventDateIso: string
): Promise<boolean> {
  const [y, m, d] = eventDateIso.split("-").map(Number);
  const dayBefore = new Date(Date.UTC(y, m - 1, d - 1)).toISOString();
  const dayAfter = new Date(Date.UTC(y, m - 1, d + 2)).toISOString();
  const { count } = await supabase
    .from("card_scans")
    .select("id", { count: "exact", head: true })
    .eq("card_id", cardId)
    .gte("scanned_at", dayBefore)
    .lt("scanned_at", dayAfter);
  return (count || 0) > 0;
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  }

  const supabase = getServiceClient();

  const { data: candidates, error } = await fetchAllRows((from, to) =>
    supabase
      .from("reservations")
      .select("id, card_id, event_id, events(title, event_date_iso)")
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
    const eventDateIso = (ev as { title?: string; event_date_iso?: string } | null)?.event_date_iso;
    const eventTitle = (ev as { title?: string; event_date_iso?: string } | null)?.title;
    if (!eventDateIso || !isEventExpired(eventDateIso)) continue;

    checked++;

    try {
      if (await attendedNearby(supabase, r.card_id, eventDateIso)) {
        // Sí vino, solo que el escaneo quedó guardado bajo otro evento —
        // se corrige el dato para que quede bien de ahora en más.
        await supabase
          .from("reservations")
          .update({ status: "used", noshow_checked_at: new Date().toISOString() })
          .eq("id", r.id);
        continue;
      }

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
          // Queda guardado para siempre, aunque después se reactive la
          // tarjeta — así el admin lleva la cuenta de qué fiesta se faltó.
          await supabase.from("card_block_history").insert({
            card_id: card.id,
            event_id: r.event_id,
            event_title: eventTitle || null,
          });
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
