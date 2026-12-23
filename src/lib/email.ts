import { Resend } from "resend";
import nodemailer from "nodemailer";

const FROM = process.env.EMAIL_FROM || "Rumba Liguria <no-reply@rumba-liguria.com>";

// Resend rechaza la tanda ENTERA si un solo email no tiene formato válido —
// hay cuentas viejas con datos mal cargados (sin arroba, nombres sueltos,
// un punto de más al final del dominio, etc). Se usa para filtrar antes de
// mandar un correo masivo, así una mala no le impide llegar al resto.
const EMAIL_FORMAT_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function isValidEmail(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  const e = raw.trim();
  if (!EMAIL_FORMAT_RE.test(e)) return false;
  if (e.includes("..") || e.startsWith(".") || e.endsWith(".")) return false;
  if ((e.match(/@/g) || []).length !== 1) return false;
  return true;
}

let resend: Resend | null = null;
function getResend() {
  if (!process.env.RESEND_API_KEY) {
    throw new Error("Resend no está configurado. Define RESEND_API_KEY.");
  }
  if (!resend) resend = new Resend(process.env.RESEND_API_KEY);
  return resend;
}

export async function sendEmail({
  to,
  subject,
  html,
}: {
  to: string | string[];
  subject: string;
  html: string;
}) {
  const mail = {
    from: FROM,
    to: Array.isArray(to) ? to : [to],
    subject,
    html,
  };
  const client = getResend();
  const first = await client.emails.send(mail);
  if (!first.error) return first;
  await new Promise((r) => setTimeout(r, 2000));
  const retry = await client.emails.send(mail);
  if (retry.error) throw new Error(retry.error.message);
  return retry;
}

// Para avisos masivos (nuevo evento a todos los registrados): se manda un
// correo individual a cada uno (hasta 100 por llamada) en vez de uno solo
// con todos juntos en "Para" o en copia oculta — así nadie ve el email de
// los demás, y además entrega mejor que el truco de CCO.
//
// Nunca se rinde con todo el grupo por culpa de uno solo: si Resend rechaza
// el lote completo (un email raro que pasó el filtro, un corte puntual...),
// se manda uno por uno dentro de ese grupo para salvar a los demás, y solo
// se cuenta como "falló" al que realmente no se pudo mandar.
export async function sendBulkEmail({
  recipients,
  subject,
  html,
}: {
  recipients: string[];
  subject: string;
  html: string;
}): Promise<{ sent: number; failed: string[] }> {
  const client = getResend();
  const batch = recipients.map((to) => ({ from: FROM, to, subject, html }));
  const first = await client.batch.send(batch);
  if (!first.error) return { sent: recipients.length, failed: [] };

  const failed: string[] = [];
  let sent = 0;
  for (const to of recipients) {
    try {
      const r = await client.emails.send({ from: FROM, to, subject, html });
      if (r.error) throw new Error(r.error.message);
      sent++;
    } catch {
      failed.push(to);
    }
  }
  return { sent, failed };
}

export function sendPasswordResetEmail({ to, resetUrl }: { to: string; resetUrl: string }) {
  return sendEmail({
    to,
    subject: "Recupera tu contraseña de Rumba Liguria",
    html: `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#05050b;font-family:Arial,sans-serif;color:#fff;">
      <div style="max-width:520px;margin:0 auto;padding:32px 16px;">
        <div style="background:#0b0b15;border:1px solid #26263a;border-radius:20px;padding:32px;text-align:center;">
          <img src="${resetUrl.split("/reset-password")[0]}/icon-192.png" width="64" height="64" style="border-radius:16px;" alt="Rumba Liguria" />
          <p style="color:#60a5fa;font-size:12px;font-weight:bold;letter-spacing:2px;margin:18px 0 6px;">RUMBA LIGURIA</p>
          <h1 style="font-size:24px;margin:0 0 14px;">Restablece tu contraseña</h1>
          <p style="color:#b0b0c0;line-height:1.6;margin:0 0 24px;">Recibimos una solicitud para cambiar la contraseña de tu cuenta. Este enlace es válido durante una hora y solo puede usarse una vez.</p>
          <a href="${resetUrl}" style="display:block;background:linear-gradient(90deg,#2563eb,#60a5fa);border-radius:12px;color:white;padding:14px 18px;text-decoration:none;font-weight:bold;">Crear nueva contraseña</a>
          <p style="color:#77778b;font-size:12px;line-height:1.5;margin:24px 0 0;">Si no solicitaste este cambio, puedes ignorar este correo de forma segura.</p>
        </div>
      </div>
    </body></html>`,
  });
}

// El código de acceso del panel se manda SIEMPRE por Gmail, no por Resend —
// así el cupo de Resend (50.000/mes) queda libre para lo que recibe el
// cliente (confirmaciones, tessera, avisos), y lo único que corre el riesgo
// de toparse con el límite diario de Gmail (500/día) es este código, que en
// la práctica nunca se acerca a esa cantidad.
let gmailTransporter: ReturnType<typeof nodemailer.createTransport> | null = null;
function getGmailTransporter() {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) {
    throw new Error("Gmail SMTP no está configurado. Define GMAIL_USER y GMAIL_APP_PASSWORD.");
  }
  if (!gmailTransporter) {
    gmailTransporter = nodemailer.createTransport({
      service: "gmail",
      pool: true,
      maxConnections: 2,
      auth: { user, pass },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }
  return gmailTransporter;
}

async function sendViaGmail({ to, subject, html }: { to: string; subject: string; html: string }) {
  const mail = { from: `Rumba Liguria <${process.env.GMAIL_USER}>`, to, subject, html };
  try {
    return await getGmailTransporter().sendMail(mail);
  } catch {
    await new Promise((r) => setTimeout(r, 2000));
    return await getGmailTransporter().sendMail(mail);
  }
}

export function sendAdminCodeEmail({ to, code }: { to: string; code: string }) {
  return sendViaGmail({
    to,
    subject: `Codice di accesso Rumba Liguria: ${code}`,
    html: `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#05050b;font-family:Arial,sans-serif;color:#fff;">
      <div style="max-width:520px;margin:0 auto;padding:32px 16px;">
        <div style="background:#0b0b15;border:1px solid #26263a;border-radius:20px;padding:32px;text-align:center;">
          <p style="color:#60a5fa;font-size:12px;font-weight:bold;letter-spacing:2px;margin:0 0 6px;">RUMBA LIGURIA — AREA RISERVATA</p>
          <h1 style="font-size:22px;margin:0 0 14px;">Codice di verifica</h1>
          <p style="color:#b0b0c0;line-height:1.6;margin:0 0 20px;">Usa questo codice per completare l'accesso al pannello di amministrazione. Scade tra 10 minuti.</p>
          <div style="font-size:34px;font-weight:bold;letter-spacing:10px;background:#101020;border:1px solid #26263a;border-radius:12px;padding:18px 0;margin:0 0 20px;">${code}</div>
          <p style="color:#77778b;font-size:12px;line-height:1.5;margin:0;">Se non hai richiesto tu questo accesso, cambia subito la password del pannello.</p>
        </div>
      </div>
    </body></html>`,
  });
}

export function eventAnnouncementHtml(event: {
  title: string;
  details?: string;
  price?: string;
  flyer_url?: string;
  siteUrl: string;
}) {
  const priceLabel =
    !event.price || event.price === "free" ? "Ingresso Libero 🎉" : `Prezzo: ${event.price}`;
  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#000;font-family:sans-serif;color:#fff;">
  <div style="max-width:600px;margin:0 auto;padding:24px 16px;">
    <div style="text-align:center;margin-bottom:24px;">
      <img src="https://slelguoygbfzlpylpxfs.supabase.co/storage/v1/render/image/public/project-uploads/659b52a5-69ae-4783-b222-bf54f8c81855/logo-1771260580239.png?width=200&height=200&resize=contain"
        width="64" height="64" style="border-radius:50%;border:2px solid #3b82f6;" alt="Rumba Liguria" />
      <h1 style="color:#3b82f6;font-size:22px;margin:12px 0 4px;">Rumba Liguria Events</h1>
    </div>
    <div style="background:#0a0a12;border:1px solid #1e3a5f;border-radius:16px;overflow:hidden;">
      ${event.flyer_url ? `<img src="${event.flyer_url}" alt="${event.title}" style="width:100%;display:block;" />` : ""}
      <div style="padding:24px;">
        <h2 style="color:#fff;font-size:24px;margin:0 0 12px;">${event.title}</h2>
        ${event.details ? `<p style="color:#9ca3af;white-space:pre-line;margin:0 0 16px;line-height:1.6;">${event.details}</p>` : ""}
        <div style="display:inline-block;background:#1e3a5f;color:#60a5fa;padding:6px 16px;border-radius:999px;font-size:14px;margin-bottom:24px;">${priceLabel}</div>
        <a href="${event.siteUrl}" style="display:block;background:linear-gradient(90deg,#2563eb,#3b82f6);color:#fff;text-align:center;padding:14px;border-radius:12px;text-decoration:none;font-weight:600;font-size:16px;">
          Prenota il tuo posto →
        </a>
      </div>
    </div>
    <p style="text-align:center;color:#4b5563;font-size:12px;margin-top:20px;">
      Hai ricevuto questa email perché sei registrato su Rumba Liguria Events.
    </p>
  </div>
</body>
</html>`;
}

export function qrTicketHtml(opts: {
  eventTitle: string;
  userEmail: string;
  guestCount: number;
  tickets: { code: string; verifyUrl: string; qrImageUrl: string }[];
  invoiceUrl?: string | null;
}) {
  const ticketsHtml = opts.tickets.map((ticket, index) => `
    <div style="background:#0a0a12;border:1px solid #1e3a5f;border-radius:16px;padding:24px;text-align:center;margin-bottom:24px;">
      <div style="background:#22c55e20;border:1px solid #22c55e40;border-radius:12px;padding:12px;margin-bottom:20px;">
        <p style="color:#4ade80;font-size:16px;font-weight:600;margin:0;">🎟️ Biglietto ${index + 1} di ${opts.guestCount}</p>
      </div>
      <h2 style="color:#fff;font-size:20px;margin:0 0 8px;">${opts.eventTitle}</h2>
      <p style="color:#9ca3af;margin:0 0 4px;">${opts.userEmail}</p>
      <div style="background:#fff;border-radius:12px;padding:16px;display:inline-block;margin-bottom:16px;">
        <img src="${ticket.qrImageUrl}" width="200" height="200" alt="QR Code" style="display:block;" />
      </div>
      <p style="color:#6b7280;font-size:12px;margin:0 0 8px;">Codice: <strong style="color:#9ca3af;font-family:monospace;">${ticket.code}</strong></p>
      <p style="color:#6b7280;font-size:12px;margin:0 0 20px;">Mostra questo QR all'ingresso</p>
      <a href="${ticket.verifyUrl}" style="display:block;background:linear-gradient(90deg,#2563eb,#3b82f6);color:#fff;text-align:center;padding:12px;border-radius:12px;text-decoration:none;font-weight:600;font-size:14px;">
        Verifica Biglietto
      </a>
    </div>
  `).join("");

  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#000;font-family:sans-serif;color:#fff;">
  <div style="max-width:480px;margin:0 auto;padding:24px 16px;">
    <div style="text-align:center;margin-bottom:24px;">
      <img src="https://slelguoygbfzlpylpxfs.supabase.co/storage/v1/render/image/public/project-uploads/659b52a5-69ae-4783-b222-bf54f8c81855/logo-1771260580239.png?width=200&height=200&resize=contain"
        width="64" height="64" style="border-radius:50%;border:2px solid #3b82f6;" alt="Rumba Liguria" />
      <h1 style="color:#3b82f6;font-size:22px;margin:12px 0 4px;">La tua Prenotazione</h1>
      <p style="color:#9ca3af;font-size:14px;margin-bottom:24px;">Hai prenotato per ${opts.guestCount} ${opts.guestCount === 1 ? "persona" : "persone"}. Trovi qui sotto tutti i tuoi biglietti.</p>
    </div>
    
    ${ticketsHtml}

    ${opts.invoiceUrl ? `
    <a href="${opts.invoiceUrl}" style="display:block;background:#1f2937;border:1px solid #374151;color:#e5e7eb;text-align:center;padding:12px;border-radius:12px;text-decoration:none;font-weight:600;font-size:14px;margin-bottom:16px;">
      📄 Scarica la fattura
    </a>
    ` : ""}

    <p style="text-align:center;color:#4b5563;font-size:12px;margin-top:20px;">
      Conserva questa email — ogni QR è valido per una singola entrata.
    </p>
  </div>
</body>
</html>`;
}

export function rentalPaymentHtml(opts: {
  itemName: string;
  customerName?: string;
  amountCents: number;
  invoiceUrl?: string | null;
}) {
  const amount = (opts.amountCents / 100).toFixed(2).replace(".", ",");
  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#000;font-family:sans-serif;color:#fff;">
  <div style="max-width:480px;margin:0 auto;padding:24px 16px;">
    <div style="text-align:center;margin-bottom:24px;">
      <img src="https://slelguoygbfzlpylpxfs.supabase.co/storage/v1/render/image/public/project-uploads/659b52a5-69ae-4783-b222-bf54f8c81855/logo-1771260580239.png?width=200&height=200&resize=contain"
        width="64" height="64" style="border-radius:50%;border:2px solid #3b82f6;" alt="Rumba Liguria" />
      <h1 style="color:#3b82f6;font-size:22px;margin:12px 0 4px;">Pagamento confermato</h1>
    </div>
    <div style="background:#0a0a12;border:1px solid #1e3a5f;border-radius:16px;padding:24px;text-align:center;">
      ${opts.customerName ? `<p style="color:#9ca3af;margin:0 0 4px;">Ciao ${opts.customerName},</p>` : ""}
      <p style="color:#d1d5db;font-size:15px;line-height:1.6;margin:0 0 16px;">Abbiamo ricevuto il tuo pagamento per il noleggio:</p>
      <h2 style="color:#fff;font-size:20px;margin:0 0 8px;">${opts.itemName}</h2>
      <p style="color:#4ade80;font-size:24px;font-weight:bold;margin:0 0 20px;">€ ${amount}</p>
      ${opts.invoiceUrl ? `
      <a href="${opts.invoiceUrl}" style="display:block;background:#1f2937;border:1px solid #374151;color:#e5e7eb;text-align:center;padding:12px;border-radius:12px;text-decoration:none;font-weight:600;font-size:14px;">
        📄 Scarica la fattura
      </a>
      ` : ""}
    </div>
    <p style="text-align:center;color:#4b5563;font-size:12px;margin-top:20px;">Grazie per aver scelto Rumba Liguria.</p>
  </div>
</body>
</html>`;
}

const CARD_DEACTIVATED_TEXT = {
  it: {
    subject: "La tua tessera Rumba Liguria è stata disattivata",
    title: "Tessera disattivata",
    hello: (name: string) => `Ciao ${name},`,
    intro: "Ti scriviamo per informarti che la tua tessera digitale Rumba Liguria è stata disattivata.",
    reasonLabel: "Motivo:",
    noReason: "Non è stato indicato un motivo specifico.",
    outro: "Se pensi che si tratti di un errore, scrivici e lo verifichiamo con piacere.",
  },
  es: {
    subject: "Tu tarjeta Rumba Liguria ha sido desactivada",
    title: "Tarjeta desactivada",
    hello: (name: string) => `Hola ${name},`,
    intro: "Te escribimos para informarte que tu tarjeta digital Rumba Liguria ha sido desactivada.",
    reasonLabel: "Motivo:",
    noReason: "No se indicó un motivo específico.",
    outro: "Si crees que es un error, escríbenos y lo revisamos con gusto.",
  },
  en: {
    subject: "Your Rumba Liguria card has been deactivated",
    title: "Card deactivated",
    hello: (name: string) => `Hi ${name},`,
    intro: "We're writing to let you know that your Rumba Liguria digital card has been deactivated.",
    reasonLabel: "Reason:",
    noReason: "No specific reason was given.",
    outro: "If you think this is a mistake, reach out and we'll be happy to check it.",
  },
} as const;

export function cardDeactivatedSubject(lang: "it" | "es" | "en") {
  return (CARD_DEACTIVATED_TEXT[lang] || CARD_DEACTIVATED_TEXT.it).subject;
}

export function cardDeactivatedHtml(opts: { fullName: string; reason: string | null; lang: "it" | "es" | "en" }) {
  const t = CARD_DEACTIVATED_TEXT[opts.lang] || CARD_DEACTIVATED_TEXT.it;
  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#000;font-family:sans-serif;color:#fff;">
  <div style="max-width:480px;margin:0 auto;padding:24px 16px;">
    <div style="text-align:center;margin-bottom:24px;">
      <img src="https://slelguoygbfzlpylpxfs.supabase.co/storage/v1/render/image/public/project-uploads/659b52a5-69ae-4783-b222-bf54f8c81855/logo-1771260580239.png?width=200&height=200&resize=contain"
        width="64" height="64" style="border-radius:50%;border:2px solid #ef4444;" alt="Rumba Liguria" />
      <h1 style="color:#ef4444;font-size:22px;margin:12px 0 4px;">${t.title}</h1>
    </div>
    <div style="background:#0a0a12;border:1px solid #3a1e1e;border-radius:16px;padding:24px;">
      <p style="color:#fff;font-size:15px;margin:0 0 10px;">${t.hello(opts.fullName)}</p>
      <p style="color:#d1d5db;font-size:14px;line-height:1.6;margin:0 0 16px;">${t.intro}</p>
      <div style="background:#1a0f0f;border:1px solid #3a1e1e;border-radius:10px;padding:14px;margin:0 0 16px;">
        <p style="color:#f87171;font-size:12px;font-weight:600;margin:0 0 4px;">${t.reasonLabel}</p>
        <p style="color:#e5e7eb;font-size:14px;margin:0;">${opts.reason || t.noReason}</p>
      </div>
      <p style="color:#9ca3af;font-size:13px;line-height:1.6;margin:0;">${t.outro}</p>
    </div>
  </div>
</body>
</html>`;
}

export function tesseraActivatedHtml(opts: { eventTitle: string; fullName?: string | null; invoiceUrl?: string | null }) {
  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#000;font-family:sans-serif;color:#fff;">
  <div style="max-width:480px;margin:0 auto;padding:24px 16px;">
    <div style="text-align:center;margin-bottom:24px;">
      <img src="https://slelguoygbfzlpylpxfs.supabase.co/storage/v1/render/image/public/project-uploads/659b52a5-69ae-4783-b222-bf54f8c81855/logo-1771260580239.png?width=200&height=200&resize=contain"
        width="64" height="64" style="border-radius:50%;border:2px solid #3b82f6;" alt="Rumba Liguria" />
      <h1 style="color:#3b82f6;font-size:22px;margin:12px 0 4px;">Tessera attivata</h1>
    </div>
    <div style="background:#0a0a12;border:1px solid #1e3a5f;border-radius:16px;padding:24px;text-align:center;">
      ${opts.fullName ? `<p style="color:#9ca3af;margin:0 0 4px;">Ciao ${opts.fullName},</p>` : ""}
      <p style="color:#d1d5db;font-size:15px;line-height:1.6;margin:0 0 16px;">La tua prenotazione è confermata per:</p>
      <h2 style="color:#fff;font-size:20px;margin:0 0 20px;">${opts.eventTitle}</h2>
      <div style="background:#1e3a5f20;border:1px solid #1e3a5f40;border-radius:12px;padding:14px;">
        <p style="color:#60a5fa;font-size:14px;font-weight:600;margin:0;">🪪 Usa la tua tessera per entrare</p>
      </div>
    </div>
    ${opts.invoiceUrl ? `
    <a href="${opts.invoiceUrl}" style="display:block;background:#1f2937;border:1px solid #374151;color:#e5e7eb;text-align:center;padding:12px;border-radius:12px;text-decoration:none;font-weight:600;font-size:14px;margin-top:16px;">
      📄 Scarica la fattura
    </a>
    ` : ""}
    <p style="text-align:center;color:#4b5563;font-size:12px;margin-top:20px;">
      Non ti serve nessun QR nuovo — mostra la tua tessera all'ingresso, come sempre.
    </p>
  </div>
</body>
</html>`;
}

export function prizeNotificationHtml(opts: { eventTitle: string; description: string; photoUrl?: string | null; expiresLabel?: string | null }) {
  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#000;font-family:sans-serif;color:#fff;">
  <div style="max-width:480px;margin:0 auto;padding:24px 16px;">
    <div style="text-align:center;margin-bottom:24px;">
      <img src="https://slelguoygbfzlpylpxfs.supabase.co/storage/v1/render/image/public/project-uploads/659b52a5-69ae-4783-b222-bf54f8c81855/logo-1771260580239.png?width=200&height=200&resize=contain"
        width="64" height="64" style="border-radius:50%;border:2px solid #ec4899;" alt="Rumba Liguria" />
      <p style="color:#ec4899;font-size:12px;font-weight:bold;letter-spacing:2px;margin:12px 0 4px;">RUMBA LIGURIA</p>
      <h1 style="font-size:24px;margin:0 0 4px;">🎁 Hai vinto un regalo!</h1>
    </div>
    <div style="background:#0a0a12;border:1px solid #3a1e2e;border-radius:16px;overflow:hidden;">
      ${opts.photoUrl ? `<img src="${opts.photoUrl}" alt="" style="width:100%;display:block;" />` : ""}
      <div style="padding:24px;text-align:center;">
        <p style="color:#9ca3af;font-size:13px;margin:0 0 8px;">Per l'evento</p>
        <h2 style="color:#fff;font-size:20px;margin:0 0 16px;">${opts.eventTitle}</h2>
        <div style="background:#1a0f16;border:1px solid #3a1e2e;border-radius:12px;padding:18px;">
          <p style="color:#f9a8d4;font-size:16px;font-weight:600;margin:0;">${opts.description}</p>
        </div>
        ${opts.expiresLabel ? `<p style="color:#fbbf24;font-size:13px;font-weight:600;margin:14px 0 0;">⏰ Valido fino al ${opts.expiresLabel}</p>` : ""}
      </div>
    </div>
    <p style="text-align:center;color:#4b5563;font-size:12px;margin-top:20px;">
      Ritira il tuo regalo presentandoti all'evento — ti basta la tua entrata o la tua tessera.
    </p>
  </div>
</body>
</html>`;
}

export function importantNoticeHtml(opts: { message: string; photoUrl?: string | null }) {
  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#000;font-family:sans-serif;color:#fff;">
  <div style="max-width:480px;margin:0 auto;padding:24px 16px;">
    <div style="text-align:center;margin-bottom:24px;">
      <img src="https://slelguoygbfzlpylpxfs.supabase.co/storage/v1/render/image/public/project-uploads/659b52a5-69ae-4783-b222-bf54f8c81855/logo-1771260580239.png?width=200&height=200&resize=contain"
        width="64" height="64" style="border-radius:50%;border:2px solid #3b82f6;" alt="Rumba Liguria" />
      <p style="color:#60a5fa;font-size:12px;font-weight:bold;letter-spacing:2px;margin:12px 0 4px;">RUMBA LIGURIA</p>
      <h1 style="font-size:24px;margin:0 0 4px;">📢 Avviso importante</h1>
    </div>
    <div style="background:#0a0a12;border:1px solid #1e3a5f;border-radius:16px;overflow:hidden;">
      ${opts.photoUrl ? `<img src="${opts.photoUrl}" alt="" style="width:100%;display:block;" />` : ""}
      <div style="padding:24px;text-align:center;">
        <p style="color:#e5e7eb;font-size:15px;line-height:1.6;white-space:pre-line;margin:0;">${opts.message}</p>
      </div>
    </div>
  </div>
</body>
</html>`;
}
