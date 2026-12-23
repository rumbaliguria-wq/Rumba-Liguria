"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
    Lock,
    Plus,
    Trash2,
    Edit3,
    Upload,
    Users,
    Calendar,
    X,
    Save,
    LogOut,
    Eye,
    EyeOff,
    MessageCircle,
    Settings,
    Ticket,
    CheckCircle,
    XCircle,
    Mail,
    Bell,
    MapPin,
    Star,
    Video,
    Images,
    Archive,
    ArchiveRestore,
    Camera,
    Search,
    Package,
    Phone,
    Hash,
    Gift,
    PencilLine,
    RotateCcw,
    BarChart2,
    ChevronLeft,
    ChevronRight,
    CreditCard,
    Copy,
    Link2,
    Download,
    DoorOpen,
    Ban,
    IdCard,
    Minus,
  } from "lucide-react";
import Image from "next/image";
import { QRCodeSVG } from "qrcode.react";
import QRCode from "qrcode";
import CardsPanel from "@/components/CardsPanel";
import ThemeToggle from "@/components/ThemeToggle";
import { useTheme } from "next-themes";
import OverviewTab from "./_components/OverviewTab";
import { getEventExpiryUTC } from "@/lib/eventExpiry";
import { decodeIdType } from "@/lib/cardTypes";
import { grossUpForStripeFee, formatEUR } from "@/lib/pricing";
import { isQrSafeColor, type TicketType } from "@/lib/ticketTypes";
import type {
  Event, User, Reservation, GalleryItem, HeroPhoto, RentalItem, RentalConfig,
} from "./types";

// Disegna il QR VIP con il suo numero fisso al centro — usa errorCorrectionLevel
// "H" (tollera fino al ~30% di area coperta) così il badge del numero non
// rompe la leggibilità del codice.
async function drawVipQRCanvas(url: string, vipNumber: number): Promise<HTMLCanvasElement> {
  const size = 280;
  const canvas = document.createElement("canvas");
  await QRCode.toCanvas(canvas, url, { width: size, margin: 1, errorCorrectionLevel: "H", color: { dark: "#d4a017", light: "#ffffff" } });
  const ctx = canvas.getContext("2d")!;
  const cx = canvas.width / 2, cy = canvas.height / 2;
  const badgeR = size * 0.16;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(cx, cy, badgeR, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#d4a017";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, badgeR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#111111";
  ctx.font = `700 ${Math.round(badgeR * (String(vipNumber).length > 2 ? 0.85 : 1.1))}px Arial`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(vipNumber), cx, cy + 1);
  return canvas;
}

// Entradas vendidas en efectivo: son entradas reales (no un perk VIP), así
// que llevan el QR normal en blanco y negro, sin la insignia dorada.
async function drawCashQRCanvas(url: string): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  await QRCode.toCanvas(canvas, url, { width: 280, margin: 1, errorCorrectionLevel: "M" });
  return canvas;
}

// QR liso en buena resolución — se usa para el Codice Gruppo, donde antes
// solo había un QR chiquito en pantalla que había que fotografiar (y perdía
// calidad al reenviarse hasta volverse ilegible). Si se pasa un nombre
// (p.ej. "Facultad de Abogados"), se imprime en una placa blanca redondeada
// sobre el centro del QR. IMPORTANTE: probado con un decodificador real —
// una franja que tapa TODO el ancho rompe la lectura aunque sea angosta
// (se pierde el margen de los costados); quedándose en un 65% del ancho,
// centrada, el QR sigue leyendo perfecto.
async function drawPlainQRCanvas(url: string, label?: string): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  await QRCode.toCanvas(canvas, url, { width: 500, margin: 2, errorCorrectionLevel: "H" });
  const text = label?.trim();
  if (text) {
    const ctx = canvas.getContext("2d")!;
    const upper = text.toUpperCase();
    // Probado decodificando QRs reales: hasta 140px (28% del alto) sigue
    // leyendo bien, 160px ya rompe la lectura — se deja 120px de margen.
    const boxWidth = canvas.width * 0.65;
    const boxHeight = 120;
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const x = cx - boxWidth / 2;
    const y = cy - boxHeight / 2;
    const radius = 10;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + boxWidth, y, x + boxWidth, y + boxHeight, radius);
    ctx.arcTo(x + boxWidth, y + boxHeight, x, y + boxHeight, radius);
    ctx.arcTo(x, y + boxHeight, x, y, radius);
    ctx.arcTo(x, y, x + boxWidth, y, radius);
    ctx.closePath();
    ctx.fill();
    // Arranca grande y recién achica si no entra — así una sigla corta
    // (p.ej. "E.S.N") se ve bien grande, no se queda chiquita por un tamaño
    // fijo pensado para nombres largos.
    const maxTextWidth = boxWidth - 16;
    let fontSize = Math.floor(boxHeight * 0.7);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 ${fontSize}px Arial`;
    while (ctx.measureText(upper).width > maxTextWidth && fontSize > 8) {
      fontSize -= 1;
      ctx.font = `700 ${fontSize}px Arial`;
    }
    ctx.fillStyle = "#2563eb";
    ctx.fillText(upper, cx, cy + 1);
  }
  return canvas;
}

// En el celular intenta abrir primero el menú nativo para compartir (donde
// aparece WhatsApp si está instalado); si no se puede o el navegador lo
// rechaza, descarga la imagen directamente. Devuelve true si se compartió.
async function shareOrDownloadCanvas(canvas: HTMLCanvasElement, filename: string, shareTitle: string): Promise<boolean> {
  // canvas.toBlob no debería tardar, pero si por lo que sea nunca llama al
  // callback (visto en algún entorno raro), no queremos que el botón se
  // quede "colgado" sin hacer nada — a los 3s se pasa directo a la descarga
  // por toDataURL, que es sincrónica.
  const blob: Blob | null = await Promise.race([
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png")),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
  ]);
  if (blob) {
    const file = new File([blob], filename, { type: "image/png" });
    const canShareFiles = typeof navigator !== "undefined" && !!navigator.canShare && navigator.canShare({ files: [file] });
    if (canShareFiles) {
      try {
        await navigator.share({ files: [file], title: shareTitle });
        return true;
      } catch (err) {
        // El usuario canceló el menú de compartir a propósito — no forzar la descarga.
        if (err instanceof Error && err.name === "AbortError") return true;
        // Cualquier otro fallo (ej. rechazado por el navegador): se descarga igual abajo.
      }
    }
  }
  const link = document.createElement("a");
  link.download = filename;
  link.href = canvas.toDataURL("image/png");
  link.click();
  return false;
}

// Datos mínimos de una tessera para la ventanita rápida que se abre desde
// Prenotazioni/Utenti — no hace falta el objeto Card completo de CardsPanel.
interface CardInfo {
  full_name: string;
  email: string | null;
  phone: string | null;
  id_type: string | null;
  id_number: string | null;
  country: string | null;
  city: string | null;
  birth_date: string | null;
  card_number: number | null;
  photo_url: string | null;
  visit_count?: number;
}

export default function AdminPage() {
  const router = useRouter();
  // Called before the login-screen early return, since hooks can't be conditional.
  const { resolvedTheme } = useTheme();
  const isLightTheme = resolvedTheme === "light";

  const [authenticated, setAuthenticated] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginStep, setLoginStep] = useState<"credentials" | "channel" | "code">("credentials");
  const [twoFAChannels, setTwoFAChannels] = useState<string[]>([]);
  const [twoFAMasked, setTwoFAMasked] = useState<{ email: string | null; phone: string | null }>({ email: null, phone: null });
  const [twoFAChallengeId, setTwoFAChallengeId] = useState("");
  const [twoFACode, setTwoFACode] = useState("");
  const [twoFASending, setTwoFASending] = useState(false);
  const [events, setEvents] = useState<Event[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [gallery, setGallery] = useState<GalleryItem[]>([]);
  const [activeTab, setActiveTab] = useState<"overview" | "events" | "users" | "reservations" | "gallery" | "rentals" | "cards" | "settings">("overview");
  const [vipCodesCount, setVipCodesCount] = useState<number | null>(null);
  const [clientCardsCount, setClientCardsCount] = useState<number | null>(null);
  const [cardsByEmail, setCardsByEmail] = useState<Map<string, CardInfo>>(new Map());
  const [viewingCard, setViewingCard] = useState<CardInfo | null>(null);
  const [rentalConfig, setRentalConfig] = useState<RentalConfig>({ items: [], section_name: "Noleggio Attrezzatura", button_name: "Noleggio", enabled: true });
  const [rentalForm, setRentalForm] = useState<Partial<RentalItem> & { photosUploading?: boolean }>({ name: "", description: "", price: "", duration: "", photos: [], contact_phone: "", contact_email: "", available: true });
  const [editingRental, setEditingRental] = useState<RentalItem | null>(null);
  const [showRentalForm, setShowRentalForm] = useState(false);
  const [rentalPaymentItem, setRentalPaymentItem] = useState<RentalItem | null>(null);
  const [rentalPaymentPrice, setRentalPaymentPrice] = useState("");
  const [rentalPaymentCustomerName, setRentalPaymentCustomerName] = useState("");
  const [rentalPaymentEmail, setRentalPaymentEmail] = useState("");
  const [rentalPaymentFeesToBuyer, setRentalPaymentFeesToBuyer] = useState(false);
  const [rentalPaymentTerms, setRentalPaymentTerms] = useState("");
  const [rentalPaymentGenerating, setRentalPaymentGenerating] = useState(false);
  const [rentalPaymentLink, setRentalPaymentLink] = useState<string | null>(null);
  const [rentalSaving, setRentalSaving] = useState(false);
  const [editSectionName, setEditSectionName] = useState(false);
  const [editButtonName, setEditButtonName] = useState(false);
  const [credCurrentPass, setCredCurrentPass] = useState("");
  const [credNewUser, setCredNewUser] = useState("");
  const [credNewPass, setCredNewPass] = useState("");
  const [credSaving, setCredSaving] = useState(false);
  const [secEmail, setSecEmail] = useState("");
  const [secPhone, setSecPhone] = useState("");
  const [secApiKey, setSecApiKey] = useState("");
  const [secApiKeySet, setSecApiKeySet] = useState(false);
  const [sec2FA, setSec2FA] = useState(true);
  const [secCurrentPass, setSecCurrentPass] = useState("");
  const [secSaving, setSecSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  const [formData, setFormData] = useState({
    title: "",
    details: "",
    price: "free",
    flyer_url: "",
    flyer_ratio: "16:9",
    maps_url: "",
    venue_name: "",
    is_popular: false,
    organizer: "Rumba Liguria",
    event_date: "",
    event_date_iso: "",
    event_time: "",
    event_time_end: "",
    max_tickets: "",
      max_per_person: "",
      dress_code: "",
      min_age: "",
      publish_at: "",
      sale_start: "",
      sale_end: "",
      archive_at: "",
      promo_enabled: false,
      promo_group: "3",
      promo_free: "1",
      unlisted: false,
    });
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notifyOnPublish, setNotifyOnPublish] = useState(false);
  const [notifying, setNotifying] = useState<string | null>(null);
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [showCredCurrentPass, setShowCredCurrentPass] = useState(false);
  const [showCredNewPass, setShowCredNewPass] = useState(false);
  const [galleryUploading, setGalleryUploading] = useState(false);
  const [heroPhotos, setHeroPhotos] = useState<HeroPhoto[]>([]);
  const [heroPhotoUploading, setHeroPhotoUploading] = useState(false);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const dragIdRef = useRef<string | null>(null);
  const [accentColor, setAccentColor] = useState("#3b82f6");
  const [colorSaving, setColorSaving] = useState(false);
  const [selectedEventFilter, setSelectedEventFilter] = useState<string>("all");
  const [reservationTypeFilter, setReservationTypeFilter] = useState<string>("all");
  const [reservationSearch, setReservationSearch] = useState("");
  const [statsEvent, setStatsEvent] = useState<Event | null>(null);
  const [statsTessereCount, setStatsTessereCount] = useState<number | null>(null);
  const [statsExtraCount, setStatsExtraCount] = useState<number | null>(null);
  const [tessereEntriesOpen, setTessereEntriesOpen] = useState(false);
  const [tessereEntries, setTessereEntries] = useState<{ full_name: string; city: string | null; id_type: string | null; scanned_at: string }[] | null>(null);
  const [statsPrizesCount, setStatsPrizesCount] = useState<number | null>(null);
  const [prizesEntriesOpen, setPrizesEntriesOpen] = useState(false);
  const [statsPrizesList, setStatsPrizesList] = useState<{ id: string; email: string; description: string; photo_url: string | null; expires_at: string | null; claimed_at: string | null }[] | null>(null);
  // Tarjeta de socio: quién reservó y asistió / reservó y no asistió / asistió sin reservar, para este evento.
  const [cardActivity, setCardActivity] = useState<{
    reserved_attended: { full_name: string; city: string | null; id_type: string | null }[];
    reserved_not_attended: { full_name: string; city: string | null; id_type: string | null }[];
    attended_without_reservation: { full_name: string; city: string | null; id_type: string | null }[];
    blocked: { full_name: string; city: string | null; id_type: string | null }[];
  } | null>(null);
  const [cardActivityOpen, setCardActivityOpen] = useState<"reserved_attended" | "reserved_not_attended" | "attended_without_reservation" | "blocked" | null>(null);
  const [statsDrilldown, setStatsDrilldown] = useState<{ label: string; list: Reservation[] } | null>(null);
  const [drilldownTypeFilter, setDrilldownTypeFilter] = useState<string>("all");
  const [placeSuggestions, setPlaceSuggestions] = useState<{ display_name: string; lat: string; lon: string }[]>([]);
  const [placeQuery, setPlaceQuery] = useState("");
  const [placeLoading, setPlaceLoading] = useState(false);
  const [formTicketTypes, setFormTicketTypes] = useState<TicketType[]>([]);
  const [showTicketTypeForm, setShowTicketTypeForm] = useState(false);
  const [ticketTypeStep, setTicketTypeStep] = useState<"choose" | "edit">("choose");
  const [editingTicketIndex, setEditingTicketIndex] = useState<number | null>(null);
  const DEFAULT_TICKET_DRAFT: TicketType = { name: "", color: "#3b82f6", price: undefined, description: "", quantity: null, sale_start: null, sale_end: null, feesToBuyer: false };
  const [ticketDraft, setTicketDraft] = useState<TicketType>(DEFAULT_TICKET_DRAFT);
  const [ticketDraftNetPrice, setTicketDraftNetPrice] = useState("");

  const openAddTicketType = () => {
    setEditingTicketIndex(null);
    setTicketDraft(DEFAULT_TICKET_DRAFT);
    setTicketDraftNetPrice("");
    setTicketTypeStep("choose");
    setShowTicketTypeForm(true);
  };

  const openEditTicketType = (i: number) => {
    const tt = formTicketTypes[i];
    setEditingTicketIndex(i);
    setTicketDraft(tt);
    // `price` ya es siempre el neto (lo que ve el cliente en el sitio) — la
    // comisión, si corresponde, se agrega aparte recién en Stripe.
    setTicketDraftNetPrice(tt.price ? String(tt.price) : "");
    setTicketTypeStep("edit");
    setShowTicketTypeForm(true);
  };

  const saveTicketTypeDraft = () => {
    if (!ticketDraft.name.trim()) { toast.error("Il nome del biglietto è obbligatorio"); return; }
    // El nome es la clave que usa todo el sistema para distinguir un tipo de
    // otro (precio, cupo, colore, QR, selección del cliente) — si dos
    // biglietti del mismo evento tienen el mismo nombre, el sitio no puede
    // saber cuál es cuál y se rompe de formas impredecibles.
    const nameLower = ticketDraft.name.trim().toLowerCase();
    const duplicate = formTicketTypes.some((t, i) => i !== editingTicketIndex && t.name.trim().toLowerCase() === nameLower);
    if (duplicate) { toast.error("Già esiste un biglietto con questo nome — scegline uno diverso."); return; }
    const isPaid = ticketDraft.price !== undefined || ticketDraftNetPrice.trim() !== "";
    let finalDraft: TicketType = { ...ticketDraft };
    if (isPaid) {
      const netValue = parseFloat(ticketDraftNetPrice.replace(",", "."));
      if (!Number.isFinite(netValue) || netValue <= 0) { toast.error("Inserisci un prezzo valido"); return; }
      // Siempre se guarda el neto — es lo que se ve en todo el sitio. La
      // comisión (si "feesToBuyer" está activo) se calcula al vuelo recién
      // al armar la sesión de Stripe, como una línea aparte.
      finalDraft.price = netValue;
    } else {
      finalDraft = { ...finalDraft, price: undefined, feesToBuyer: false };
    }
    if (editingTicketIndex === null) {
      setFormTicketTypes((prev) => [...prev, finalDraft]);
    } else {
      setFormTicketTypes((prev) => prev.map((t, i) => (i === editingTicketIndex ? finalDraft : t)));
    }
    setShowTicketTypeForm(false);
  };
  const [manualLinkMode, setManualLinkMode] = useState(false);
  const [showVipSection, setShowVipSection] = useState(false);
  const [vipEventId, setVipEventId] = useState("");
  const [vipCountInput, setVipCountInput] = useState("1");
  const [vipCodes, setVipCodes] = useState<{ code: string; vip_number: number }[]>([]);
  const [vipGenerating, setVipGenerating] = useState(false);
  const [vipName, setVipName] = useState("");
  const [vipDownloadingAll, setVipDownloadingAll] = useState(false);
  const [vipStatusList, setVipStatusList] = useState<{ id: string; code: string; vip_number: number | null; user_name: string; status: string }[]>([]);
  const [vipStatusLoading, setVipStatusLoading] = useState(false);
  const [vipDeletingCode, setVipDeletingCode] = useState<string | null>(null);
  const [vipBulkDeleting, setVipBulkDeleting] = useState(false);
  const [vipSelectedCodes, setVipSelectedCodes] = useState<Set<string>>(new Set());
  // Venta manual en efectivo, a un precio que el admin negocia en persona
  // (ej. descuento) — genera entradas reales, sin pasar por Stripe.
  const [showCashSaleSection, setShowCashSaleSection] = useState(false);
  const [cashSaleEventId, setCashSaleEventId] = useState("");
  const [cashSaleCountInput, setCashSaleCountInput] = useState("1");
  const [cashSalePrice, setCashSalePrice] = useState("");
  const [cashSaleName, setCashSaleName] = useState("");
  const [cashSaleEmail, setCashSaleEmail] = useState("");
  const [cashSaleGenerating, setCashSaleGenerating] = useState(false);
  const [cashSaleCodes, setCashSaleCodes] = useState<{ code: string }[]>([]);
  const [cashSaleMethod, setCashSaleMethod] = useState<"contanti" | "carta">("contanti");
  const [cashSaleFeesToBuyer, setCashSaleFeesToBuyer] = useState(false);
  const [cashSaleTerms, setCashSaleTerms] = useState("");
  const [customPaymentLink, setCustomPaymentLink] = useState<string | null>(null);
  const [cashSaleDownloadingAll, setCashSaleDownloadingAll] = useState(false);
  const [showLinksSection, setShowLinksSection] = useState(false);
  // Premios y Avisos
  const [showPrizeSection, setShowPrizeSection] = useState(false);
  const [prizeType, setPrizeType] = useState<"regalo" | "aviso">("regalo");
  const [prizeRecipientMode, setPrizeRecipientMode] = useState<"single" | "category" | "all" | "event">("single");
  const [prizeCategories, setPrizeCategories] = useState<string[]>([]);
  const [prizeEventId, setPrizeEventId] = useState("");
  const [prizeSearch, setPrizeSearch] = useState("");
  const [prizeSelectedUser, setPrizeSelectedUser] = useState<{ name: string | null; email: string } | null>(null);
  const [prizeDescription, setPrizeDescription] = useState("");
  const [prizePhotoUrl, setPrizePhotoUrl] = useState<string | null>(null);
  const [prizeExpiresAt, setPrizeExpiresAt] = useState("");
  const [prizeUploading, setPrizeUploading] = useState(false);
  const [prizeSaving, setPrizeSaving] = useState(false);
  const [prizeWhatsapp, setPrizeWhatsapp] = useState<{ url: string; name: string } | null>(null);
  const [prizeSentSummary, setPrizeSentSummary] = useState<number | null>(null);
  const [eventPrizes, setEventPrizes] = useState<{ id: string; email: string; description: string; photo_url: string | null; expires_at: string | null; claimed_at: string | null }[]>([]);
  const [scanPrize, setScanPrize] = useState<{ id: string; description: string; photo_url: string | null } | null>(null);
  const [showScanPrize, setShowScanPrize] = useState(false);
  const [linkEventId, setLinkEventId] = useState("");
  const [linkName, setLinkName] = useState("");
  const [linkPin, setLinkPin] = useState("");
  const [generatedLink, setGeneratedLink] = useState("");
  const [generatedRrppLink, setGeneratedRrppLink] = useState("");
  const [generatedPin, setGeneratedPin] = useState("");
  const [linkGenerating, setLinkGenerating] = useState(false);
  const [allLinks, setAllLinks] = useState<{eventTitle: string; name: string; url: string}[]>([]);
  const [reassignLinkName, setReassignLinkName] = useState<string | null>(null);
  const [reassignEventId, setReassignEventId] = useState("");
  const [reassigning, setReassigning] = useState(false);
  const [showArchivedLinkStats, setShowArchivedLinkStats] = useState(false);
  const [editingPinKey, setEditingPinKey] = useState<string | null>(null);
  const [pinDraft, setPinDraft] = useState("");
  const [pinSaving, setPinSaving] = useState(false);
  const [expandedLinkKey, setExpandedLinkKey] = useState<string | null>(null);
  const [linkDrilldown, setLinkDrilldown] = useState<{ name: string; eventTitle: string; list: Reservation[] } | null>(null);
  const [openArchivedLinkEvent, setOpenArchivedLinkEvent] = useState<string | null>(null);
  // Reasignar un link que ya trabajó en un evento archiviato a un evento
  // activo nuevo — mismo nombre, mismo link que ya tiene el RR.PP., vuelve
  // a funcionar para la próxima fiesta.
  const [reactivatingLinkKey, setReactivatingLinkKey] = useState<string | null>(null);
  const [reactivateEventId, setReactivateEventId] = useState("");
  const [reactivateSaving, setReactivateSaving] = useState(false);
  // Accesos de personal de entrada: link+PIN que solo dejan escanear los
  // tickets de UN evento puntual, sin ver nada del panel.
  const [doorPasses, setDoorPasses] = useState<{ id: string; name: string; pin: string; active: boolean; event_id: string; events: { title: string; event_date_iso: string | null; archived: boolean } | null }[]>([]);
  const [showDoorSection, setShowDoorSection] = useState(false);
  const [doorEventId, setDoorEventId] = useState("");
  const [doorName, setDoorName] = useState("");
  const [doorPin, setDoorPin] = useState("");
  const [doorSaving, setDoorSaving] = useState(false);
  const [expandedDoorId, setExpandedDoorId] = useState<string | null>(null);
  const [editingDoorPinId, setEditingDoorPinId] = useState<string | null>(null);
  const [doorPinDraft, setDoorPinDraft] = useState("");
  // Codice Gruppo: un solo QR que vale para mucha gente (100-200), con
  // tope opcional — cada escaneo suma una entrada en vez de bloquearse.
  const [groupPasses, setGroupPasses] = useState<{ id: string; code: string; label: string | null; max_entries: number | null; entries_count: number; event_id: string; events: { title: string; archived: boolean } | null }[]>([]);
  const [showGroupSection, setShowGroupSection] = useState(false);
  const [groupEventId, setGroupEventId] = useState("");
  const [groupLabel, setGroupLabel] = useState("");
  const [groupMaxInput, setGroupMaxInput] = useState("");
  const [groupSaving, setGroupSaving] = useState(false);
  const placeDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // QR Scanner
  const [showScanEventPicker, setShowScanEventPicker] = useState(false);
  const [scanEventId, setScanEventId] = useState<string | null>(null);
  const [showScanner, setShowScanner] = useState(false);
  const [scanResult, setScanResult] = useState<{ name: string; email: string; event: string; code: string; rawCode: string; userType?: string; isVip?: boolean; isGroup?: boolean; groupLabel?: string; groupCount?: number; groupMax?: number | null } | null>(null);
  const [cardScanResult, setCardScanResult] = useState<{ full_name: string; photo_url: string | null; id_type: string | null; visit_count: number; logged: boolean; eventTitle?: string; activated: boolean | null } | null>(null);
  const [liveCounts, setLiveCounts] = useState<{ reservations: number; tessere: number; extra: number } | null>(null);
  const [extraEntryLoading, setExtraEntryLoading] = useState(false);
  const [scanConfirming, setScanConfirming] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanLoading, setScanLoading] = useState(false);
  const [scanSuccess, setScanSuccess] = useState(false);
  const [userSearch, setUserSearch] = useState("");
  const [userTypeFilter, setUserTypeFilter] = useState<string>("all");
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastScannedRef = useRef<string | null>(null);
  const fetchReservationsRef = useRef<(() => Promise<void>) | null>(null);

  const stopScanner = useCallback(() => {
    if (scanIntervalRef.current) {
      clearInterval(scanIntervalRef.current);
      clearTimeout(scanIntervalRef.current as unknown as ReturnType<typeof setTimeout>);
      scanIntervalRef.current = null;
    }
    if (streamRef.current) { streamRef.current.getTracks().forEach(t => t.stop()); streamRef.current = null; }
    const video = videoRef.current;
    if (video) { video.srcObject = null; }
  }, []);

  const closeScanner = useCallback(() => {
    stopScanner();
    setShowScanner(false);
    setScanResult(null);
    setCardScanResult(null);
    setScanError(null);
    setScanSuccess(false);
    setScanLoading(false);
    setScanConfirming(false);
    setScanEventId(null);
    setLiveCounts(null);
    setScanPrize(null);
    setShowScanPrize(false);
    lastScannedRef.current = null;
  }, [stopScanner]);

  const handleValidateCode = useCallback(async (raw: string) => {
    if (lastScannedRef.current === raw) return;
    lastScannedRef.current = raw;
    // QR contains full URL: https://domain.com/verify/CODE — extract just the code
    let code = raw.trim();
    try {
      const url = new URL(raw);
      const parts = url.pathname.split("/").filter(Boolean);
      const idx = parts.indexOf("verify");
      if (idx !== -1 && parts[idx + 1]) {
        code = parts[idx + 1];
      } else if (parts.length > 0) {
        code = parts[parts.length - 1];
      }
    } catch {
      // Not a URL, use raw value
    }
    if (scanIntervalRef.current) { clearInterval(scanIntervalRef.current); scanIntervalRef.current = null; }
    setScanLoading(true);
    setScanError(null);
    setScanResult(null);
    setCardScanResult(null);
    setScanPrize(null);
    setShowScanPrize(false);
    try {
      // Only fetch info — do NOT confirm yet, wait for user to press confirm button
      const infoRes = await fetch(`/api/reservations/${code}`);
      if (!infoRes.ok) {
        const d = await infoRes.json();
        // Non è un codice di prenotazione — prova come tessera cliente prima
        // di arrendersi. Così l'addetto non deve scegliere in anticipo cosa
        // sta per scansionare: biglietto o tessera, va bene lo stesso scanner.
        if (d.error === "Reservation not found") {
          try {
            const cardRes = await fetch("/api/cards/scan", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ code, event_id: scanEventId }),
            });
            const cardData = await cardRes.json();
            if (cardRes.ok) {
              setCardScanResult({
                full_name: cardData.card.full_name,
                photo_url: cardData.card.photo_url,
                id_type: cardData.card.id_type,
                visit_count: cardData.visit_count,
                logged: cardData.logged,
                eventTitle: cardData.scan?.events?.title,
                activated: cardData.activated,
              });
              setScanLoading(false);
              if (scanEventId) {
                fetch(`/api/events/${scanEventId}/live-counts`).then((r) => r.json()).then(setLiveCounts).catch(() => {});
                if (cardData.card?.email) {
                  fetch(`/api/admin/prizes/match?event_id=${scanEventId}&email=${encodeURIComponent(cardData.card.email)}`)
                    .then((r) => r.json()).then((d) => setScanPrize(d.prize || null)).catch(() => {});
                }
              }
              return;
            }
            setScanError(cardData.error || "Codice non riconosciuto");
            setScanLoading(false);
            return;
          } catch {
            setScanError("Errore di connessione");
            setScanLoading(false);
            return;
          }
        }
        setScanError(d.error || "Prenotazione non trovata");
        setScanLoading(false);
        return;
      }
      const reservation = await infoRes.json();
      if (scanEventId && reservation.event_id !== scanEventId) {
        setScanError(`Biglietto di un altro evento (${reservation.events?.title || "sconosciuto"})`);
        setScanLoading(false);
        return;
      }
      // Codice Gruppo: se registra al toque, sin pedir confirmación — con
      // 100/200 personas en la puerta no hay tiempo de revisar una por una
      // como con una prenotazione normal.
      if (reservation.is_group) {
        try {
          const patchRes = await fetch(`/api/reservations/${code}`, { method: "PATCH" });
          const d = await patchRes.json().catch(() => ({}));
          if (!patchRes.ok) {
            setScanError(d.error || "Errore validazione");
            setScanLoading(false);
            return;
          }
          setScanResult({
            name: reservation.group.label,
            email: "",
            event: reservation.events?.title || "Evento",
            code,
            rawCode: code,
            isGroup: true,
            groupLabel: reservation.group.label,
            groupCount: d.group?.entries_count ?? reservation.group.entries_count,
            groupMax: reservation.group.max_entries,
          });
          setScanSuccess(true);
          setScanLoading(false);
          fetchReservationsRef.current?.();
          if (scanEventId) {
            fetch(`/api/events/${scanEventId}/live-counts`).then((r) => r.json()).then(setLiveCounts).catch(() => {});
          }
        } catch {
          setScanError("Errore di connessione");
          setScanLoading(false);
        }
        return;
      }
      if (reservation.status === "used") { setScanError("Già utilizzato"); setScanLoading(false); return; }
      if (reservation.status === "cancelled") { setScanError("Prenotazione cancellata"); setScanLoading(false); return; }
      if (reservation.status === "expired") { setScanError("QR scaduto"); setScanLoading(false); return; }
      if (reservation.status === "vip_used") { setScanError("VIP già utilizzato"); setScanLoading(false); return; }
      // Show info card — user must press confirm to mark as used
      // Fetch user type for non-VIP users
      let userType: string | undefined;
      if (!reservation.is_vip && reservation.user_email && reservation.user_email !== "__vip__") {
        try {
          const uRes = await fetch(`/api/users/by-email?email=${encodeURIComponent(reservation.user_email)}`);
          if (uRes.ok) {
            const uData = await uRes.json();
            userType = uData.userType || undefined;
          }
        } catch {}
      }
      setScanResult({
        name: reservation.user_name || "—",
        email: reservation.user_email === "__vip__" ? (reservation.events?.title || "Evento") : (reservation.user_email || "—"),
        event: reservation.events?.title || "Evento",
        code,
        rawCode: code,
        userType,
        isVip: reservation.is_vip || false,
      });
      if (scanEventId && reservation.user_email && reservation.user_email !== "__vip__") {
        fetch(`/api/admin/prizes/match?event_id=${scanEventId}&email=${encodeURIComponent(reservation.user_email)}`)
          .then((r) => r.json()).then((d) => setScanPrize(d.prize || null)).catch(() => {});
      }
    } catch { setScanError("Errore di connessione"); }
    finally { setScanLoading(false); }
  }, [scanEventId]);

  const handleConfirmEntry = useCallback(async () => {
    if (!scanResult) return;
    setScanConfirming(true);
    try {
      const patchRes = await fetch(`/api/reservations/${scanResult.rawCode}`, { method: "PATCH" });
      const d = await patchRes.json().catch(() => ({}));
      if (!patchRes.ok) {
        setScanError(d.error || "Errore validazione");
        setScanResult(null);
        setScanConfirming(false);
        return;
      }
      if (d.is_group) {
        setScanResult((prev) => prev ? { ...prev, groupCount: d.group.entries_count } : prev);
      }
      setScanSuccess(true);
      fetchReservationsRef.current?.();
      if (scanEventId) {
        fetch(`/api/events/${scanEventId}/live-counts`).then((r) => r.json()).then(setLiveCounts).catch(() => {});
      }
    } catch { setScanError("Errore di connessione"); setScanResult(null); }
    finally { setScanConfirming(false); }
  }, [scanResult, scanEventId]);

  const handleExtraEntry = useCallback(async (delta: 1 | -1) => {
    if (!scanEventId || extraEntryLoading) return;
    setExtraEntryLoading(true);
    try {
      const res = await fetch(`/api/events/${scanEventId}/extra-entries`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delta }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) setLiveCounts((prev) => prev ? { ...prev, extra: d.extra_entries } : prev);
    } catch { /* se puede reintentar con otro tap */ }
    finally { setExtraEntryLoading(false); }
  }, [scanEventId, extraEntryLoading]);

  const startScanner = useCallback(async () => {
    setScanResult(null); setCardScanResult(null); setScanError(null); setScanSuccess(false); setScanLoading(false); setScanConfirming(false);
    lastScannedRef.current = null;
    if (scanIntervalRef.current) { clearInterval(scanIntervalRef.current); scanIntervalRef.current = null; }
    if (streamRef.current) { streamRef.current.getTracks().forEach(t => t.stop()); streamRef.current = null; }

    // La cámara sólo funciona en un contexto seguro: https:// o http://localhost.
    // Si entras por la IP de red (http://192.168.x.x) el navegador la bloquea.
    if (typeof window !== "undefined" && (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)) {
      setScanError(
        `La fotocamera richiede una connessione sicura. Apri il pannello da "localhost" oppure avvia il server in HTTPS (npm run dev:https).`
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        }
      });
      streamRef.current = stream;

      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        video.setAttribute("playsinline", "true");
        video.setAttribute("muted", "true");
        video.muted = true;
        video.playsInline = true;
        await video.play().catch(() => {});
      }

      // Detectar si BarcodeDetector está disponible (Android Chrome nativo - mucho más rápido)
      const hasBarcodeDetector = typeof window !== "undefined" && "BarcodeDetector" in window;

      if (hasBarcodeDetector) {
        // @ts-ignore
        const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        const tick = async () => {
          const vid = videoRef.current;
          if (!vid || vid.readyState < 2 || !streamRef.current) return;
          try {
            // @ts-ignore
            const barcodes = await detector.detect(vid);
            if (barcodes.length > 0 && barcodes[0].rawValue) {
              await handleValidateCode(barcodes[0].rawValue);
              return;
            }
          } catch {}
          if (streamRef.current) {
            scanIntervalRef.current = setTimeout(tick, 250) as unknown as ReturnType<typeof setInterval>;
          }
        };
        scanIntervalRef.current = setTimeout(tick, 500) as unknown as ReturnType<typeof setInterval>;
      } else {
        // Fallback: jsqr para Safari / otros navegadores
        const jsQR = (await import("jsqr")).default;
        const canvas = canvasRef.current;
        scanIntervalRef.current = setInterval(() => {
          const vid = videoRef.current;
          if (!vid || !canvas || vid.readyState < 2) return;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (!ctx) return;
          canvas.width = vid.videoWidth || 640;
          canvas.height = vid.videoHeight || 480;
          ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const qr = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: "dontInvert" });
          if (qr?.data) handleValidateCode(qr.data);
        }, 300);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("Permission") || msg.includes("NotAllowed")) {
        setScanError("Permesso fotocamera negato. Abilita la fotocamera nelle impostazioni.");
      } else if (msg.includes("NotFound") || msg.includes("DevicesNotFound")) {
        setScanError("Nessuna fotocamera trovata su questo dispositivo.");
      } else {
        setScanError("Non è stato possibile accedere alla fotocamera.");
      }
    }
  }, [handleValidateCode]);

  // Arranca la cámara recién cuando scanEventId YA se actualizó y se vio
  // reflejado en un nuevo render (no en el mismo clic que lo setea) — si no,
  // handleValidateCode queda atado al scanEventId viejo (null) para toda esa
  // sesión de escaneo: el encabezado muestra bien el evento elegido, pero el
  // escaneo de tessera se registra como "Evento Privato" por error.
  useEffect(() => {
    if (showScanner && scanEventId) startScanner();
    return () => stopScanner();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showScanner, scanEventId]);

  const fetchEvents = useCallback(async () => {
    const res = await fetch("/api/admin/events");
    const data = await res.json();
    if (Array.isArray(data)) {
      // Sort: active first (by event_date_iso asc), then archived (by date desc)
      const active = data.filter((e: Event) => !e.archived).sort((a: Event, b: Event) => {
        if (a.event_date_iso && b.event_date_iso) return a.event_date_iso.localeCompare(b.event_date_iso);
        if (a.event_date_iso) return -1;
        if (b.event_date_iso) return 1;
        return 0;
      });
      const archived = data.filter((e: Event) => e.archived).sort((a: Event, b: Event) => {
        if (a.event_date_iso && b.event_date_iso) return b.event_date_iso.localeCompare(a.event_date_iso);
        if (a.event_date_iso) return -1;
        if (b.event_date_iso) return 1;
        return 0;
      });
      setEvents([...active, ...archived]);
    }
  }, []);

  const fetchUsers = useCallback(async () => {
    try {
      const res = await fetch("/api/users");
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data)) setUsers(data);
    } catch {}
  }, []);

  const fetchDoorPasses = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/door-passes");
      const data = await res.json();
      if (Array.isArray(data)) setDoorPasses(data);
    } catch {}
  }, []);

  const fetchGroupPasses = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/group-passes");
      const data = await res.json();
      if (Array.isArray(data)) setGroupPasses(data);
    } catch {}
  }, []);

    const formatDisplayName = (name: string | null | undefined, email: string): string => {
      if (!name || name.includes("@")) {
        return email
          .split("@")[0]
          .replace(/[._0-9]/g, " ")
          .trim()
          .replace(/\b\w/g, (c) => c.toUpperCase())
          .replace(/\s+/g, " ")
          .trim() || email;
      }
      return name;
    };

    const fetchReservations = useCallback(async () => {
      const res = await fetch("/api/reservations");
      const data = await res.json();
      if (Array.isArray(data)) {
        const enriched = data.map((r: Reservation) => ({
          ...r,
          user_name: formatDisplayName(r.user_name, r.user_email),
        }));
        const sorted = enriched.sort((a: Reservation, b: Reservation) => {
          const archA = a.events?.archived ? 1 : 0;
          const archB = b.events?.archived ? 1 : 0;
          if (archA !== archB) return archA - archB;
          const dateA = a.events?.event_date_iso || "9999-99-99";
          const dateB = b.events?.event_date_iso || "9999-99-99";
          if (dateA !== dateB) {
            if (!archA) return dateA.localeCompare(dateB);
            return dateB.localeCompare(dateA);
          }
          const statusOrder: Record<string, number> = { "active": 0, "used": 1, "cancelled": 2 };
          const orderA = statusOrder[a.status] ?? 3;
          const orderB = statusOrder[b.status] ?? 3;
          if (orderA !== orderB) return orderA - orderB;
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        });
        setReservations(sorted);
      }
    }, []);

    // Guardar referencia para usar en handleValidateCode
    fetchReservationsRef.current = fetchReservations;

  const fetchGallery = useCallback(async () => {
    const res = await fetch("/api/gallery");
    const data = await res.json();
    if (Array.isArray(data)) setGallery(data);
  }, []);

  const fetchHeroPhotos = useCallback(async () => {
    const res = await fetch("/api/hero-photos");
    const data = await res.json();
    if (Array.isArray(data)) setHeroPhotos(data);
  }, []);

  const fetchRentals = useCallback(async () => {
    try {
      const res = await fetch("/api/rentals");
      const data = await res.json();
      if (data && !data.error) setRentalConfig(data as RentalConfig);
    } catch {}
  }, []);

  const fetchSecurity = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/security");
      const data = await res.json();
      if (data && !data.error) {
        setSecEmail(data.admin_email || "");
        setSecPhone(data.admin_phone || "");
        setSecApiKeySet(!!data.whatsapp_apikey_set);
        setSec2FA(data.two_factor_enabled !== false);
      }
    } catch {}
  }, []);

  useEffect(() => {
    // La sesión vive en una cookie httpOnly firmada por el servidor. Aquí sólo
    // preguntamos si sigue siendo válida para decidir qué pantalla mostrar.
    try {
      localStorage.removeItem("rumba_admin"); // limpia sesiones persistentes antiguas
      const prefill = sessionStorage.getItem("rumba_admin_user");
      if (prefill) {
        setUsername(prefill);
        sessionStorage.removeItem("rumba_admin_user");
      }
    } catch {}
    fetch("/api/admin/session")
      .then((r) => r.json())
      .then((d) => setAuthenticated(!!d.authenticated))
      .catch(() => {})
      .finally(() => setAuthChecked(true));
  }, []);

  // Fetched unconditionally (not just once logged in) so the login screen
  // itself picks up the real brand color instead of the default blue.
  useEffect(() => {
    fetch("/api/admin/color").then(r => r.json()).then(d => {
      if (d.accent_color) setAccentColor(d.accent_color);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (authenticated) {
      // Solo lo que necesitan la Panoramica y el marco. Los datos de cada
      // pestaña (hero, sicurezza) se cargan al abrirla — ver los tab onClick.
      fetchEvents();
      fetchUsers();
      fetchReservations();
      fetchGallery();
      fetchRentals();
      fetchDoorPasses();
      fetchGroupPasses();
      // Lightweight counts for the "Panoramica" dashboard — reuse the same
      // endpoints CardsPanel and the VIP generator already fetch from.
      fetch("/api/reservations/vip").then((r) => r.json()).then((d) => { if (Array.isArray(d)) setVipCodesCount(d.length); }).catch(() => {});
      fetch("/api/cards").then((r) => r.json()).then((d) => {
        if (!Array.isArray(d)) return;
        setClientCardsCount(d.length);
        const map = new Map<string, CardInfo>();
        for (const c of d) {
          if (c.email) map.set(String(c.email).toLowerCase(), c);
        }
        setCardsByEmail(map);
      }).catch(() => {});
    }
  }, [authenticated, fetchEvents, fetchUsers, fetchReservations, fetchGallery, fetchRentals, fetchDoorPasses, fetchGroupPasses]);

  const finishLogin = () => {
    // La cookie de sesión ya la ha puesto el servidor (login directo o 2FA).
    setAuthenticated(true);
    setLoginStep("credentials");
    setTwoFACode("");
    setPassword("");
    toast.success("Benvenuto, Admin!");
  };

  const requestCode = async (channel: string) => {
    setTwoFASending(true);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, channel }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.challengeId) {
        setTwoFAChallengeId(data.challengeId);
        setTwoFACode("");
        setLoginStep("code");
        toast.success(channel === "email" ? "Codice inviato via email" : "Codice inviato su WhatsApp");
      } else {
        toast.error(data.error || "Impossibile inviare il codice");
      }
    } catch {
      toast.error("Errore di connessione");
    } finally {
      setTwoFASending(false);
    }
  };

  const verifyCode = async () => {
    setTwoFASending(true);
    try {
      const res = await fetch("/api/admin/2fa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: twoFAChallengeId, code: twoFACode }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        finishLogin();
      } else {
        toast.error(data.error || "Codice errato");
        if (res.status === 429 || res.status === 400) {
          setLoginStep(twoFAChannels.length > 1 ? "channel" : "credentials");
        }
      }
    } catch {
      toast.error("Errore di connessione");
    } finally {
      setTwoFASending(false);
    }
  };

  const handleLogin = async () => {
    setLoginLoading(true);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        finishLogin();
        return;
      }
      if (res.ok && data.twoFactor) {
        const channels: string[] = data.channels || [];
        setTwoFAChannels(channels);
        setTwoFAMasked({ email: data.maskedEmail ?? null, phone: data.maskedPhone ?? null });
        if (channels.length === 1) {
          await requestCode(channels[0]);
        } else {
          setLoginStep("channel");
        }
        return;
      }
      toast.error(data.error && data.error !== "Invalid credentials" ? data.error : "Credenziali non valide");
    } catch {
      toast.error("Errore di connessione");
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    setAuthenticated(false);
    try { localStorage.removeItem("rumba_admin"); } catch {}
    setLoginStep("credentials");
    setUsername("");
    setPassword("");
    setTwoFACode("");
    setTwoFAChallengeId("");
    setTwoFAChannels([]);
    // Esperamos a que se borre la cookie antes de salir, así en la página
    // principal el chequeo de sesión ya no encuentra el acceso rápido al panel.
    await fetch("/api/admin/logout", { method: "POST" }).catch(() => {});
    router.push("/");
  };

  const handleSecurityUpdate = async () => {
    if (!secCurrentPass) {
      toast.error("Inserisci la password attuale");
      return;
    }
    setSecSaving(true);
    try {
      const res = await fetch("/api/admin/security", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: secCurrentPass,
          admin_email: secEmail,
          admin_phone: secPhone,
          whatsapp_apikey: secApiKey || undefined,
          two_factor_enabled: sec2FA,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        toast.success("Impostazioni di sicurezza salvate!");
        setSecCurrentPass("");
        if (secApiKey) setSecApiKeySet(true);
        setSecApiKey("");
      } else {
        toast.error(data.error || "Errore");
      }
    } catch {
      toast.error("Errore di connessione");
    } finally {
      setSecSaving(false);
    }
  };

  const handleCredentialsUpdate = async () => {
    if (!credCurrentPass || !credNewUser || !credNewPass) {
      toast.error("Compila tutti i campi");
      return;
    }
    setCredSaving(true);
    try {
      const res = await fetch("/api/admin/credentials", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: credCurrentPass,
          newUsername: credNewUser,
          newPassword: credNewPass,
        }),
      });
      if (res.ok) {
        toast.success("Credenziali aggiornate!");
        setCredCurrentPass("");
        setCredNewUser("");
        setCredNewPass("");
      } else {
        const data = await res.json();
        toast.error(data.error || "Errore");
      }
    } catch {
      toast.error("Errore di connessione");
    } finally {
      setCredSaving(false);
    }
  };

  const resizeImage = (file: File, ratio: string): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      const img = new window.Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);

        // Just cap the longest side at 2160px, preserving aspect ratio — no cropping
        const MAX = 2160;
        let dw = img.width;
        let dh = img.height;
        if (dw > MAX || dh > MAX) {
          const scale = Math.min(MAX / dw, MAX / dh);
          dw = Math.round(dw * scale);
          dh = Math.round(dh * scale);
        }

        const canvas = document.createElement("canvas");
        canvas.width = dw;
        canvas.height = dh;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(img, 0, 0, dw, dh);

        canvas.toBlob(
          (blob) => blob ? resolve(blob) : reject(new Error("Canvas toBlob failed")),
          "image/jpeg",
          0.92
        );
      };
      img.onerror = reject;
      img.src = url;
    });
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      // Detect real image dimensions to auto-set the ratio
      const detectedRatio = await new Promise<string>((resolve) => {
        const img = new window.Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
          URL.revokeObjectURL(url);
          const r = img.width / img.height;
          if (r < 0.8) resolve("9:16");       // tall portrait
          else if (r > 1.2) resolve("16:9");  // wide landscape
          else resolve("1:1");                  // square
        };
        img.onerror = () => { URL.revokeObjectURL(url); resolve(formData.flyer_ratio || "16:9"); };
        img.src = url;
      });

      // Upload the original file directly — no resizing, no cropping
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/events/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (res.ok) {
        setFormData((prev) => ({ ...prev, flyer_url: data.url, flyer_ratio: detectedRatio }));
        toast.success(`Flyer caricato! (${detectedRatio} rilevato automaticamente)`);
      } else {
        toast.error(data.error || "Errore upload");
      }
    } catch {
      toast.error("Errore upload");
    } finally {
      setUploading(false);
    }
  };

  // El Prezzo general ya no se tipea a mano — se arma solo según los
  // Biglietti: sin ninguno queda gratis, con uno solo es ese precio, con
  // varios distintos se muestra "Da €X" (el más barato) para el badge
  // general del evento (detalle público, listados, etc.).
  const derivePriceFromTicketTypes = (types: TicketType[]): string => {
    const paid = types.filter((t) => t.price && t.price > 0).map((t) => t.price as number);
    if (paid.length === 0) return "free";
    const min = Math.min(...paid);
    const max = Math.max(...paid);
    return min === max ? String(min) : `Da €${min}`;
  };

  const handleSave = async () => {
    if (!formData.title.trim()) {
      toast.error("Il titolo è obbligatorio");
      return;
    }
    setSaving(true);
    const validTicketTypes = formTicketTypes.filter(tt => tt.name.trim());
    const body = {
      ...formData,
      price: derivePriceFromTicketTypes(validTicketTypes),
      ticket_types: validTicketTypes,
      publish_at: formData.publish_at ? new Date(formData.publish_at).toISOString() : null,
      sale_start: formData.sale_start ? new Date(formData.sale_start).toISOString() : null,
      sale_end: formData.sale_end ? new Date(formData.sale_end).toISOString() : null,
      archive_at: formData.archive_at ? new Date(formData.archive_at).toISOString() : null,
      promo_group: formData.promo_enabled ? formData.promo_group : null,
      promo_free: formData.promo_enabled ? formData.promo_free : null,
      notifyUsers: notifyOnPublish,
    };

    try {
      if (editingEvent) {
        const res = await fetch(`/api/events/${editingEvent.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (res.ok) {
          toast.success("Evento aggiornato!");
          resetForm();
          fetchEvents();
        } else {
          const data = await res.json();
          toast.error(data.error || "Errore");
        }
      } else {
        const res = await fetch("/api/events", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
        if (res.ok) {
          toast.success("Evento creato!");
          resetForm();
          fetchEvents();
        } else {
          const data = await res.json();
          toast.error(data.error || "Errore");
        }
      }
    } catch (err) {
      toast.error("Errore di connessione: " + (err instanceof Error ? err.message : "sconosciuto"));
    } finally {
      setSaving(false);
    }
  };

    const handleDelete = async (id: string) => {
      if (!confirm("Sei sicuro di voler eliminare questo evento?")) return;
      const res = await fetch(`/api/events/${id}`, { method: "DELETE" });
      if (res.ok) {
        toast.success("Evento eliminato!");
        fetchEvents();
      } else {
        toast.error("Errore eliminazione");
      }
    };

    const handleArchive = async (event: Event) => {
      const newArchived = !event.archived;
      const res = await fetch(`/api/events/${event.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...event,
          archived: newArchived,
        }),
      });
      if (res.ok) {
        toast.success(newArchived ? "Evento archiviato!" : "Evento ripristinato!");
        fetchEvents();
      } else {
        toast.error("Errore");
      }
    };

  const handleEdit = (event: Event) => {
    setEditingEvent(event);
    setFormData({
      title: event.title,
      details: event.details || "",
      price: event.price,
      flyer_url: event.flyer_url || "",
      flyer_ratio: event.flyer_ratio || "16:9",
      maps_url: event.maps_url || "",
      venue_name: event.venue_name || "",
      is_popular: event.is_popular || false,
      organizer: event.organizer || "Rumba Liguria",
        event_date: event.event_date || "",
        event_date_iso: event.event_date_iso || "",
        event_time: event.event_time || "",
        event_time_end: event.event_time_end || "",
          max_tickets: event.max_tickets ? String(event.max_tickets) : "",
          max_per_person: event.max_per_person ? String(event.max_per_person) : "",
        dress_code: event.dress_code || "",
      min_age: event.min_age ? String(event.min_age) : "",
      publish_at: event.publish_at ? (() => {
        const d = new Date(event.publish_at);
        const z = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - z).toISOString().slice(0, 16);
      })() : "",
      sale_start: event.sale_start ? (() => {
        const d = new Date(event.sale_start);
        const z = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - z).toISOString().slice(0, 16);
      })() : "",
      sale_end: event.sale_end ? (() => {
        const d = new Date(event.sale_end);
        const z = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - z).toISOString().slice(0, 16);
      })() : "",
      archive_at: event.archive_at ? (() => {
        const d = new Date(event.archive_at);
        const z = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - z).toISOString().slice(0, 16);
      })() : "",
      promo_enabled: !!(event.promo_group && event.promo_free),
      promo_group: event.promo_group ? String(event.promo_group) : "3",
      promo_free: event.promo_free ? String(event.promo_free) : "1",
      unlisted: !!event.unlisted,
      });
      setFormTicketTypes(event.ticket_types || []);
      setPlaceQuery(event.maps_url || "");
      setPlaceSuggestions([]);
      setShowForm(true);
  };

  const handleCancelReservation = async (id: string) => {
    if (!confirm("Eliminare definitivamente questa prenotazione? Non si potrà più recuperare.")) return;
    const res = await fetch(`/api/reservations/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Prenotazione eliminata!");
      setReservations(prev => prev.filter(x => x.id !== id));
    } else {
      const data = await res.json().catch(() => ({}));
      toast.error(data.error || "Errore cancellazione");
    }
  };

  const handleRestoreReservation = async (id: string) => {
    const res = await fetch(`/api/reservations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ restore: true }),
    });
    if (res.ok) {
      toast.success("Prenotazione ripristinata!");
      setReservations(prev => prev.map(x => x.id === id ? { ...x, status: "active" } : x));
    } else {
      toast.error("Errore ripristino");
    }
  };

  const downloadVipCodes = async (items: { code: string; vip_number: number | null }[]) => {
    if (items.length === 0) return;
    setVipDownloadingAll(true);
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "https://rumbaliguria.com";
      const files: File[] = [];
      for (const item of items) {
        const url = `${origin}/verify/${item.code}`;
        const canvas = await drawVipQRCanvas(url, item.vip_number ?? 0);
        const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
        if (blob) files.push(new File([blob], `vip-${item.vip_number}-${item.code}.png`, { type: "image/png" }));
      }

      // On phones, hand the images to the native share sheet so the user can
      // save them all to Photos (or send them straight on) in one go — no zip
      // to unpack. Desktop browsers mostly don't support sharing files, so
      // fall back to triggering the downloads one after another there.
      const canShareFiles = typeof navigator !== "undefined" && !!navigator.canShare && navigator.canShare({ files });
      if (canShareFiles) {
        try {
          await navigator.share({ files, title: "Codici VIP Rumba Liguria" });
          toast.success("Salva o condividi le immagini dal pannello aperto");
          return;
        } catch (shareErr) {
          // L'utente ha cancellato la condivisione: non è un errore, non scaricare nulla.
          if (shareErr instanceof Error && shareErr.name === "AbortError") return;
          // Il browser dice di poter condividere ma poi rifiuta (es. troppi file
          // o troppo pesanti insieme) — invece di fallire, si scaricano uno a uno.
        }
      }

      for (const file of files) {
        const link = document.createElement("a");
        link.download = file.name;
        link.href = URL.createObjectURL(file);
        link.click();
        URL.revokeObjectURL(link.href);
        await new Promise((r) => setTimeout(r, 250));
      }
      toast.success(`${files.length} QR scaricati!`);
    } catch (err) {
      // User cancelling the native share sheet throws an AbortError — not a real failure
      if (err instanceof Error && err.name === "AbortError") return;
      toast.error("Errore durante il download");
    } finally {
      setVipDownloadingAll(false);
    }
  };

  const handleDownloadAllVip = () => downloadVipCodes(vipCodes);
  const handleDownloadSelectedVip = () => {
    const items = vipStatusList.filter((r) => vipSelectedCodes.has(r.code));
    downloadVipCodes(items);
  };
  const handleDownloadOneVip = async (code: string, vipNumber: number | null) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://rumbaliguria.com";
    const url = `${origin}/verify/${code}`;
    try {
      const canvas = await drawVipQRCanvas(url, vipNumber ?? 0);
      const shared = await shareOrDownloadCanvas(canvas, `vip-${vipNumber}-${code}.png`, "Codice VIP Rumba Liguria");
      if (!shared) toast.success("QR scaricato!");
    } catch { toast.error("Errore download"); }
  };

  const handleGenerateCashSale = async () => {
    if (!cashSaleEventId) { toast.error("Seleziona un evento"); return; }
    const count = Math.max(1, Math.min(20, parseInt(cashSaleCountInput) || 1));
    setCashSaleCountInput(String(count));
    const price = parseFloat(cashSalePrice.replace(",", "."));
    if (!Number.isFinite(price) || price <= 0) { toast.error("Inserisci il prezzo totale incassato"); return; }
    setCashSaleGenerating(true);
    try {
      const res = await fetch("/api/admin/cash-sale", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event_id: cashSaleEventId,
          guest_count: count,
          total_price: price,
          customer_name: cashSaleName.trim() || undefined,
          customer_email: cashSaleEmail.trim() || undefined,
        }),
      });
      const d = await res.json();
      if (res.ok) {
        setCashSaleCodes(d.codes || []);
        toast.success(`${count} ${count === 1 ? "biglietto generato" : "biglietti generati"} per ${price}€!`);
        fetchReservationsRef.current?.();
      } else toast.error(d.error || "Errore");
    } catch { toast.error("Errore di connessione"); }
    finally { setCashSaleGenerating(false); }
  };

  const handleGenerateCustomLink = async () => {
    if (!cashSaleEventId) { toast.error("Seleziona un evento"); return; }
    const count = Math.max(1, parseInt(cashSaleCountInput) || 1);
    setCashSaleCountInput(String(count));
    const price = parseFloat(cashSalePrice.replace(",", "."));
    if (!Number.isFinite(price) || price <= 0) { toast.error("Inserisci il prezzo totale concordato"); return; }
    if (!cashSaleEmail.trim()) { toast.error("L'email del cliente è obbligatoria per il link di pagamento"); return; }
    setCashSaleGenerating(true);
    setCustomPaymentLink(null);
    try {
      const res = await fetch("/api/admin/custom-payment-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event_id: cashSaleEventId,
          guest_count: count,
          total_price: price,
          customer_name: cashSaleName.trim() || undefined,
          customer_email: cashSaleEmail.trim(),
          fees_to_buyer: cashSaleFeesToBuyer,
          terms: cashSaleTerms.trim() || undefined,
        }),
      });
      const d = await res.json();
      if (res.ok) {
        setCustomPaymentLink(d.url);
        toast.success("Link di pagamento generato!");
      } else toast.error(d.error || "Errore");
    } catch { toast.error("Errore di connessione"); }
    finally { setCashSaleGenerating(false); }
  };

  const fetchEventPrizes = useCallback(async (eventId: string) => {
    if (!eventId) { setEventPrizes([]); return; }
    try {
      const res = await fetch(`/api/admin/prizes?event_id=${eventId}`);
      const d = await res.json();
      if (Array.isArray(d)) setEventPrizes(d);
    } catch { /* lista secundaria, no bloquea el resto */ }
  }, []);

  const handleUploadPrizePhoto = async (file: File) => {
    setPrizeUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/admin/prizes/upload", { method: "POST", body: formData });
      const d = await res.json();
      if (res.ok) setPrizePhotoUrl(d.url);
      else toast.error(d.error || "Errore caricamento foto");
    } catch { toast.error("Errore di connessione"); }
    finally { setPrizeUploading(false); }
  };

  // El pool de "a quién se le puede mandar algo" combina Utenti (cuenta o
  // prenotazione) con las tessere que no tienen ninguna de las dos — igual
  // que ya hace el buscador de "una persona".
  const prizeRecipientPool = (() => {
    const userEmails = new Set(users.map(u => u.email.toLowerCase()));
    const cardOnly = Array.from(cardsByEmail.values())
      .filter(c => c.email && !userEmails.has(c.email.toLowerCase()))
      .map(c => ({ email: c.email as string, userType: null as string | null }));
    return [...users.map(u => ({ email: u.email, userType: u.userType ?? null })), ...cardOnly];
  })();

  const resolvePrizeRecipients = (): string[] => {
    if (prizeRecipientMode === "single") return prizeSelectedUser ? [prizeSelectedUser.email] : [];
    // "Tutti" no incluye a los turistas: ya se fueron después de su única
    // noche, avisarles de algo nuevo es gastar mensajes inútilmente.
    if (prizeRecipientMode === "all") return Array.from(new Set(
      prizeRecipientPool.filter(p => p.userType !== "TURISTA").map(p => p.email.toLowerCase())
    ));
    if (prizeRecipientMode === "event") {
      if (!prizeEventId) return [];
      // Solo gente real: se descartan los códigos VIP/Link/Gruppo, que
      // comparten la tabla pero no son un email de cliente de verdad.
      return Array.from(new Set(
        reservations
          .filter(r => r.event_id === prizeEventId && (r.status === "active" || r.status === "used"))
          .map(r => r.user_email?.toLowerCase())
          .filter((e): e is string => !!e && e !== "__vip__" && e !== "__group__" && !e.startsWith("__link__"))
      ));
    }
    // categoria — la gente que solo tiene tessera no tiene categoría, no entra acá.
    return Array.from(new Set(
      prizeRecipientPool
        .filter(p => p.userType && prizeCategories.includes(p.userType))
        .map(p => p.email.toLowerCase())
    ));
  };

  const handleSavePrize = async () => {
    const recipients = resolvePrizeRecipients();
    if (recipients.length === 0) {
      toast.error(
        prizeRecipientMode === "single" ? "Seleziona una persona dalla lista Utenti" :
        prizeRecipientMode === "category" ? "Seleziona almeno una categoria" :
        prizeRecipientMode === "event" ? "Seleziona un evento con prenotazioni" :
        "Nessun destinatario trovato"
      );
      return;
    }
    if (prizeType === "regalo" && !prizeEventId) { toast.error("Seleziona un evento"); return; }
    if (!prizeDescription.trim()) { toast.error(prizeType === "regalo" ? "Scrivi cosa ha vinto" : "Scrivi il messaggio"); return; }
    setPrizeSaving(true);
    try {
      const res = await fetch("/api/admin/prizes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: prizeType,
          event_id: prizeEventId || null,
          recipients,
          description: prizeDescription.trim(),
          photo_url: prizePhotoUrl,
          expires_at: prizeType === "regalo" && prizeExpiresAt ? new Date(prizeExpiresAt).toISOString() : undefined,
        }),
      });
      const d = await res.json();
      if (res.ok) {
        toast.success(`${prizeType === "regalo" ? "Premio" : "Avviso"} inviato a ${d.sent} ${d.sent === 1 ? "persona" : "persone"}!`);
        setPrizeSentSummary(d.sent);
        const expiresLabel = d.expires_at ? new Date(d.expires_at).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Rome" }) : null;
        if (d.phone && recipients.length === 1) {
          const text = prizeType === "regalo"
            ? `Ciao${prizeSelectedUser?.name ? ` ${prizeSelectedUser.name}` : ""}! 🎁 Hai vinto: "${prizeDescription.trim()}" per ${d.event_title}.${expiresLabel ? ` Valido fino al ${expiresLabel}.` : ""} Vieni a ritirarlo!`
            : `Ciao${prizeSelectedUser?.name ? ` ${prizeSelectedUser.name}` : ""}! 📢 ${prizeDescription.trim()}`;
          setPrizeWhatsapp({ url: `https://wa.me/${d.phone.replace(/[^0-9+]/g, "")}?text=${encodeURIComponent(text)}`, name: prizeSelectedUser?.name || recipients[0] });
        } else {
          setPrizeWhatsapp(null);
        }
        setPrizeSelectedUser(null);
        setPrizeSearch("");
        setPrizeCategories([]);
        setPrizeDescription("");
        setPrizePhotoUrl(null);
        setPrizeExpiresAt("");
        if (prizeEventId) fetchEventPrizes(prizeEventId);
      } else toast.error(d.error || "Errore");
    } catch { toast.error("Errore di connessione"); }
    finally { setPrizeSaving(false); }
  };

  const handleDeletePrize = async (id: string) => {
    if (!confirm("Eliminare questo premio?")) return;
    const res = await fetch(`/api/admin/prizes/${id}`, { method: "DELETE" });
    if (res.ok) { toast.success("Premio eliminato"); fetchEventPrizes(prizeEventId); }
    else toast.error("Errore eliminazione");
  };

  const openRentalPaymentForm = (item: RentalItem) => {
    setRentalPaymentItem(item);
    const guessed = item.price?.match(/[\d.,]+/)?.[0]?.replace(",", ".") || "";
    setRentalPaymentPrice(guessed);
    setRentalPaymentCustomerName("");
    setRentalPaymentEmail("");
    setRentalPaymentFeesToBuyer(!!item.feesToBuyer);
    setRentalPaymentTerms(item.terms || "");
    setRentalPaymentLink(null);
  };

  const handleGenerateRentalPaymentLink = async () => {
    if (!rentalPaymentItem) return;
    const price = parseFloat(rentalPaymentPrice.replace(",", "."));
    if (!Number.isFinite(price) || price <= 0) { toast.error("Inserisci il prezzo concordato"); return; }
    if (!rentalPaymentEmail.trim()) { toast.error("L'email del cliente è obbligatoria per il link di pagamento"); return; }
    setRentalPaymentGenerating(true);
    setRentalPaymentLink(null);
    try {
      const res = await fetch("/api/admin/rental-payment-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item_name: rentalPaymentItem.name,
          total_price: price,
          customer_name: rentalPaymentCustomerName.trim() || undefined,
          customer_email: rentalPaymentEmail.trim(),
          fees_to_buyer: rentalPaymentFeesToBuyer,
          terms: rentalPaymentTerms.trim() || undefined,
        }),
      });
      const d = await res.json();
      if (res.ok) {
        setRentalPaymentLink(d.url);
        toast.success("Link di pagamento generato!");
      } else toast.error(d.error || "Errore");
    } catch { toast.error("Errore di connessione"); }
    finally { setRentalPaymentGenerating(false); }
  };

  const handleDownloadOneCashSale = async (code: string) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://rumbaliguria.com";
    try {
      const canvas = await drawCashQRCanvas(`${origin}/verify/${code}`);
      const link = document.createElement("a");
      link.download = `biglietto-${code}.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
      toast.success("QR scaricato!");
    } catch { toast.error("Errore download"); }
  };

  const handleDownloadAllCashSale = async () => {
    if (cashSaleCodes.length === 0) return;
    setCashSaleDownloadingAll(true);
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "https://rumbaliguria.com";
      const files: File[] = [];
      for (const item of cashSaleCodes) {
        const canvas = await drawCashQRCanvas(`${origin}/verify/${item.code}`);
        const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
        if (blob) files.push(new File([blob], `biglietto-${item.code}.png`, { type: "image/png" }));
      }
      const canShareFiles = typeof navigator !== "undefined" && !!navigator.canShare && navigator.canShare({ files });
      if (canShareFiles) {
        await navigator.share({ files, title: "Biglietti Rumba Liguria" });
        toast.success("Salva o condividi le immagini dal pannello aperto");
        return;
      }
      for (const file of files) {
        const link = document.createElement("a");
        link.download = file.name;
        link.href = URL.createObjectURL(file);
        link.click();
        URL.revokeObjectURL(link.href);
        await new Promise((r) => setTimeout(r, 250));
      }
      toast.success(`${files.length} QR scaricati!`);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      toast.error("Errore durante il download");
    } finally {
      setCashSaleDownloadingAll(false);
    }
  };

  const fetchVipStatus = async () => {
    if (!vipEventId) { toast.error("Seleziona un evento"); return; }
    setVipStatusLoading(true);
    try {
      const res = await fetch(`/api/reservations/vip?event_id=${vipEventId}`);
      const data = await res.json();
      if (res.ok) {
        setVipStatusList(data);
        setVipSelectedCodes(new Set());
      } else toast.error(data.error || "Errore");
    } catch {
      toast.error("Errore di connessione");
    } finally {
      setVipStatusLoading(false);
    }
  };

  // Shared by the single-row delete button and both bulk-delete actions.
  const deleteVipCodes = async (codes: string[]) => {
    const results = await Promise.all(
      codes.map((code) =>
        fetch("/api/reservations/vip", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code }),
        }).then((res) => ({ code, ok: res.ok }))
      )
    );
    const deletedCodes = new Set(results.filter((r) => r.ok).map((r) => r.code));
    setVipStatusList((prev) => prev.filter((r) => !deletedCodes.has(r.code)));
    setVipCodes((prev) => prev.filter((c) => !deletedCodes.has(c.code)));
    setVipSelectedCodes((prev) => {
      const next = new Set(prev);
      deletedCodes.forEach((c) => next.delete(c));
      return next;
    });
    return { deletedCount: deletedCodes.size, failedCount: results.length - deletedCodes.size };
  };

  const handleDeleteVipCode = async (code: string) => {
    if (!confirm("Eliminare definitivamente questo codice VIP?")) return;
    setVipDeletingCode(code);
    try {
      const { deletedCount, failedCount } = await deleteVipCodes([code]);
      if (deletedCount > 0) toast.success("Codice eliminato!");
      else if (failedCount > 0) toast.error("Errore eliminazione");
    } catch {
      toast.error("Errore di connessione");
    } finally {
      setVipDeletingCode(null);
    }
  };

  const handleDeleteAllCancelledVip = async () => {
    const toDelete = vipStatusList.filter((r) => r.status === "cancelled").map((r) => r.code);
    if (toDelete.length === 0) return;
    if (!confirm(`Eliminare definitivamente ${toDelete.length} codici annullati?`)) return;
    setVipBulkDeleting(true);
    try {
      const { deletedCount, failedCount } = await deleteVipCodes(toDelete);
      if (failedCount > 0) toast.error(`${deletedCount} eliminati, ${failedCount} falliti`);
      else toast.success(`${deletedCount} codici eliminati!`);
    } catch {
      toast.error("Errore di connessione");
    } finally {
      setVipBulkDeleting(false);
    }
  };

  const handleDeleteSelectedVip = async () => {
    const toDelete = Array.from(vipSelectedCodes);
    if (toDelete.length === 0) return;
    if (!confirm(`Eliminare definitivamente ${toDelete.length} codici selezionati?`)) return;
    setVipBulkDeleting(true);
    try {
      const { deletedCount, failedCount } = await deleteVipCodes(toDelete);
      if (failedCount > 0) toast.error(`${deletedCount} eliminati, ${failedCount} falliti`);
      else toast.success(`${deletedCount} codici eliminati!`);
    } catch {
      toast.error("Errore di connessione");
    } finally {
      setVipBulkDeleting(false);
    }
  };

  const handleToggleCheckIn = async (r: Reservation) => {
    const res = await fetch(`/api/reservations/${r.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ toggle: true }),
    });
    if (res.ok) {
      const data = await res.json();
      const newStatus = data.newStatus as string;
      const checkedInAt = newStatus === "used" ? new Date().toISOString() : null;
      setReservations(prev => prev.map(x => x.id === r.id ? { ...x, status: newStatus, checked_in_at: checkedInAt } : x));
    } else {
      toast.error("Errore check-in");
    }
  };

  const handleReassignLink = async (name: string) => {
    if (!reassignEventId) return;
    setReassigning(true);
    try {
      const res = await fetch("/api/custom-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event_id: reassignEventId, name }),
      });
      const d = await res.json();
      if (res.ok) {
        toast.success(`Link di "${name}" riassegnato al nuovo evento!`);
        setReassignLinkName(null);
        setReassignEventId("");
        fetchUsers();
      } else toast.error(d.error || "Errore");
    } catch { toast.error("Errore di connessione"); }
    finally { setReassigning(false); }
  };

  const handleSaveDoorPass = async () => {
    if (!doorName.trim()) { toast.error("Inserisci il nome dell'accesso"); return; }
    if (!doorEventId) { toast.error("Seleziona un evento"); return; }
    if (!doorPin.trim()) { toast.error("Inserisci un PIN"); return; }
    setDoorSaving(true);
    try {
      const res = await fetch("/api/admin/door-passes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: doorName.trim(), event_id: doorEventId, pin: doorPin.trim() }),
      });
      const d = await res.json();
      if (res.ok) {
        toast.success(d.updated ? "Accesso aggiornato!" : "Accesso creato!");
        setDoorName("");
        setDoorPin("");
        fetchDoorPasses();
      } else toast.error(d.error || "Errore");
    } catch { toast.error("Errore di connessione"); }
    finally { setDoorSaving(false); }
  };

  const handleChangeDoorPin = async (pass: { id: string; name: string; event_id: string }) => {
    if (!doorPinDraft.trim()) { toast.error("Inserisci il nuovo PIN"); return; }
    setDoorSaving(true);
    try {
      const res = await fetch("/api/admin/door-passes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: pass.name, event_id: pass.event_id, pin: doorPinDraft.trim() }),
      });
      const d = await res.json();
      if (res.ok) {
        toast.success(`Nuovo PIN di "${pass.name}": ${doorPinDraft.trim()}`);
        setEditingDoorPinId(null);
        setDoorPinDraft("");
        fetchDoorPasses();
      } else toast.error(d.error || "Errore");
    } catch { toast.error("Errore di connessione"); }
    finally { setDoorSaving(false); }
  };

  const handleToggleDoorActive = async (pass: { id: string; active: boolean }) => {
    try {
      const res = await fetch("/api/admin/door-passes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: pass.id, active: !pass.active }),
      });
      if (res.ok) { toast.success(pass.active ? "Accesso disattivato" : "Accesso riattivato"); fetchDoorPasses(); }
      else toast.error("Errore");
    } catch { toast.error("Errore di connessione"); }
  };

  const handleDeleteDoorPass = async (pass: { id: string; name: string }) => {
    if (!confirm(`Eliminare definitivamente l'accesso "${pass.name}"? Il suo link smetterà di funzionare.`)) return;
    try {
      const res = await fetch("/api/admin/door-passes", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: pass.id }),
      });
      if (res.ok) { toast.success("Accesso eliminato"); fetchDoorPasses(); }
      else toast.error("Errore");
    } catch { toast.error("Errore di connessione"); }
  };

  const handleCreateGroupPass = async () => {
    if (!groupEventId) { toast.error("Seleziona un evento"); return; }
    setGroupSaving(true);
    try {
      const res = await fetch("/api/admin/group-passes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event_id: groupEventId, label: groupLabel.trim() || undefined, max_entries: groupMaxInput.trim() || null }),
      });
      const d = await res.json();
      if (res.ok) {
        toast.success("Codice gruppo creato!");
        setGroupLabel("");
        setGroupMaxInput("");
        fetchGroupPasses();
      } else toast.error(d.error || "Errore");
    } catch { toast.error("Errore di connessione"); }
    finally { setGroupSaving(false); }
  };

  const handleDeleteGroupPass = async (pass: { id: string; label: string | null }) => {
    if (!confirm(`Eliminare definitivamente il codice "${pass.label || "Gruppo"}"? Le entrate già registrate restano nelle statistiche.`)) return;
    try {
      const res = await fetch("/api/admin/group-passes", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: pass.id }),
      });
      if (res.ok) { toast.success("Codice eliminato"); fetchGroupPasses(); }
      else toast.error("Errore");
    } catch { toast.error("Errore di connessione"); }
  };

  const handleChangePin = async (name: string, eventId: string) => {
    if (!pinDraft.trim()) { toast.error("Inserisci il nuovo PIN"); return; }
    setPinSaving(true);
    try {
      const res = await fetch("/api/custom-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event_id: eventId, name, pin: pinDraft.trim() }),
      });
      const d = await res.json();
      if (res.ok) {
        toast.success(`Nuovo PIN di "${name}": ${pinDraft.trim()}`);
        setEditingPinKey(null);
        setPinDraft("");
        fetchReservationsRef.current?.();
      } else toast.error(d.error || "Errore");
    } catch { toast.error("Errore di connessione"); }
    finally { setPinSaving(false); }
  };

  const handleReactivateLink = async (name: string, pin: string | null | undefined) => {
    if (!reactivateEventId) { toast.error("Seleziona un evento"); return; }
    setReactivateSaving(true);
    try {
      const res = await fetch("/api/custom-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event_id: reactivateEventId, name, pin: pin || undefined }),
      });
      const d = await res.json();
      if (res.ok) {
        toast.success(`"${name}" riattivato per il nuovo evento!`);
        setReactivatingLinkKey(null);
        setReactivateEventId("");
        fetchReservationsRef.current?.();
      } else toast.error(d.error || "Errore");
    } catch { toast.error("Errore di connessione"); }
    finally { setReactivateSaving(false); }
  };

  const handleDeleteUser = async (id: string, email?: string) => {
    if (!confirm("Sei sicuro di voler eliminare questo utente?")) return;
    // reservation-only users have fake id like "res-email@..." — delete by email from reservations
    if (id.startsWith("res-") && email) {
      const res = await fetch(`/api/users/${encodeURIComponent(email)}?type=reservation`, { method: "DELETE" });
      if (res.ok) { toast.success("Utente eliminato!"); fetchUsers(); }
      else toast.error("Errore eliminazione");
      return;
    }
    // Codice Gruppo: id tipo "group-Label" — borra todas las entradas de ese grupo
    if (id.startsWith("group-")) {
      const label = id.slice("group-".length);
      const res = await fetch(`/api/users/${encodeURIComponent(label)}?type=group`, { method: "DELETE" });
      if (res.ok) { toast.success("Gruppo eliminato!"); fetchUsers(); }
      else toast.error("Errore eliminazione");
      return;
    }
    const res = await fetch(`/api/users/${id}`, { method: "DELETE" });
    if (res.ok) { toast.success("Utente eliminato!"); fetchUsers(); }
    else toast.error("Errore eliminazione");
  };

  const handleSaveRental = async () => {
    setRentalSaving(true);
    try {
      const method = editingRental ? "PUT" : "POST";
      const body = editingRental ? { ...rentalForm, id: editingRental.id } : rentalForm;
      const res = await fetch("/api/rentals", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (res.ok) {
        toast.success(editingRental ? "Attrezzatura aggiornata!" : "Attrezzatura aggiunta!");
        setShowRentalForm(false);
        setEditingRental(null);
        setRentalForm({ name: "", description: "", price: "", duration: "", photos: [], contact_phone: "", contact_email: "", available: true });
        fetchRentals();
      } else {
        const d = await res.json();
        toast.error(d.error || "Errore");
      }
    } catch { toast.error("Errore"); }
    finally { setRentalSaving(false); }
  };

  const handleDeleteRental = async (id: string) => {
    if (!confirm("Eliminare definitivamente questa attrezzatura? L'azione non può essere annullata.")) return;
    const res = await fetch("/api/rentals", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
    if (res.ok) { toast.success("Eliminata!"); fetchRentals(); }
    else toast.error("Errore eliminazione");
  };

  const handleArchiveRental = async (item: RentalItem) => {
    const newArchived = !item.archived;
    const res = await fetch("/api/rentals", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, archived: newArchived }),
    });
    if (res.ok) {
      toast.success(newArchived ? "Archiviata!" : "Ripristinata!");
      setRentalConfig(prev => ({ ...prev, items: prev.items.map(i => i.id === item.id ? { ...i, archived: newArchived } : i) }));
    } else {
      toast.error("Errore");
    }
  };

  const handleRentalPhotoUpload = async (files: FileList) => {
    const uploads: string[] = [];
    for (const file of Array.from(files)) {
      const fd = new FormData(); fd.append("file", file);
      const res = await fetch("/api/rentals/upload", { method: "POST", body: fd });
      if (res.ok) { const d = await res.json(); uploads.push(d.url); }
    }
    setRentalForm(p => ({ ...p, photos: [...(p.photos || []), ...uploads] }));
  };

  const handleUpdateRentalConfig = async (field: string, value: string) => {
    const res = await fetch("/api/rentals", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "config", [field]: value }) });
    if (res.ok) { fetchRentals(); toast.success("Salvato!"); }
  };

  const handleNotifyEvent = async (eventId: string, eventTitle: string) => {
    if (!confirm(`Inviare una email a tutti gli utenti registrati per l'evento "${eventTitle}"?`)) return;
    setNotifying(eventId);
    try {
      const res = await fetch(`/api/events/${eventId}/notify`, { method: "POST" });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.skipped > 0 ? `Email inviata a ${data.sent} utenti! (${data.skipped} non raggiunti)` : `Email inviata a ${data.sent} utenti!`);
      } else {
        toast.error(data.error || "Errore invio email");
      }
    } catch {
      toast.error("Errore di connessione");
    } finally {
      setNotifying(null);
    }
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setGalleryUploading(true);
    let uploaded = 0;
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/gallery/upload", { method: "POST", body: fd });
        if (res.ok) uploaded++;
      }
      toast.success(`${uploaded} file caricati nella galleria!`);
      fetchGallery();
    } catch {
      toast.error("Errore upload galleria");
    } finally {
      setGalleryUploading(false);
      e.target.value = "";
    }
  };

  const handleDeleteGalleryItem = async (id: string) => {
    const res = await fetch(`/api/gallery/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Rimosso dalla galleria");
      fetchGallery();
    } else {
      toast.error("Errore rimozione");
    }
  };

  const handleHeroPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setHeroPhotoUploading(true);
    let uploaded = 0;
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/hero-photos/upload", { method: "POST", body: fd });
        if (res.ok) uploaded++;
      }
      if (uploaded > 0) toast.success(`${uploaded} foto aggiunte alla Hero!`);
      fetchHeroPhotos();
    } catch {
      toast.error("Errore upload");
    } finally {
      setHeroPhotoUploading(false);
      e.target.value = "";
    }
  };

  const handleDeleteHeroPhoto = async (id: string) => {
    const res = await fetch(`/api/hero-photos/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Foto rimossa dalla Hero");
      fetchHeroPhotos();
    } else {
      toast.error("Errore rimozione");
    }
  };

  const handleDragStart = (id: string) => {
    dragIdRef.current = id;
  };

  const handleDragOver = (e: React.DragEvent, id: string) => {
    e.preventDefault();
    setDragOverId(id);
  };

    const handleDrop = async (targetId: string) => {
    const sourceId = dragIdRef.current;
    if (!sourceId || sourceId === targetId) {
      setDragOverId(null);
      return;
    }
    const active = events.filter(e => !e.archived);
    const sourceIdx = active.findIndex(e => e.id === sourceId);
    const targetIdx = active.findIndex(e => e.id === targetId);
    const reordered = [...active];
    const [moved] = reordered.splice(sourceIdx, 1);
    reordered.splice(targetIdx, 0, moved);
    // Optimistic update
    setEvents([...reordered, ...events.filter(e => e.archived)]);
    setDragOverId(null);
    dragIdRef.current = null;
    await fetch("/api/events/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: reordered.map(e => e.id) }),
    });
  };

    // Génova (donde está el negocio) — usado para priorizar resultados
    // cercanos sin descartar el resto, a diferencia de un filtro por radio.
    const GENOVA_LON = 8.9463;
    const GENOVA_LAT = 44.4056;

    const handlePlaceSearch = (value: string) => {
      setPlaceQuery(value);
      setFormData((p) => ({ ...p, maps_url: value }));
      setPlaceSuggestions([]);
      if (placeDebounceRef.current) clearTimeout(placeDebounceRef.current);
      if (!value.trim() || value.startsWith("http")) return;
      placeDebounceRef.current = setTimeout(async () => {
        setPlaceLoading(true);
        try {
          const key = process.env.NEXT_PUBLIC_GEOAPIFY_KEY;
          // Búsqueda por nombre de negocio (bares, discotecas, clubes...),
          // priorizando lo cercano a Génova sin descartar el resto — así un
          // lugar real no desaparece solo por estar mal etiquetado o un
          // poco más lejos.
          const res = await fetch(
            `https://api.geoapify.com/v1/geocode/autocomplete?text=${encodeURIComponent(value)}&bias=proximity:${GENOVA_LON},${GENOVA_LAT}&limit=5&lang=it&apiKey=${key}`
          );
          const data = await res.json();
          const features = data.features ?? [];
          if (features.length > 0) {
            const suggestions = features.map((f: { properties: { formatted: string; name?: string; lon: number; lat: number } }) => ({
              display_name: f.properties.name ? `${f.properties.name} — ${f.properties.formatted}` : f.properties.formatted,
              lat: String(f.properties.lat),
              lon: String(f.properties.lon),
            }));
            setPlaceSuggestions(suggestions);
          } else {
            // fallback: búsqueda por categoría (ocio/entretenimiento) en un
            // radio amplio alrededor de Génova
            const res2 = await fetch(
              `https://api.geoapify.com/v2/places?categories=entertainment,leisure,tourism,catering&filter=circle:${GENOVA_LON},${GENOVA_LAT},100000&bias=proximity:${GENOVA_LON},${GENOVA_LAT}&limit=5&name=${encodeURIComponent(value)}&apiKey=${key}`
            );
            const data2 = await res2.json();
            const features2 = data2.features ?? [];
            const suggestions2 = features2.map((f: { properties: { formatted: string; name?: string; address_line2?: string; lon: number; lat: number } }) => ({
              display_name: [f.properties.name, f.properties.address_line2].filter(Boolean).join(" — ") || f.properties.formatted || "",
              lat: String(f.properties.lat),
              lon: String(f.properties.lon),
            }));
            setPlaceSuggestions(suggestions2);
          }
        } catch {
          // ignore
        } finally {
          setPlaceLoading(false);
        }
      }, 400);
    };

  const handlePlaceSelect = (place: { display_name: string; lat: string; lon: string }) => {
    const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lon}`;
    // "Nombre — dirección" → nos quedamos solo con el nombre para mostrarlo
    // al público (la dirección completa se ve igual al abrir el mapa).
    const venueName = place.display_name.split(" — ")[0];
    setFormData((p) => ({ ...p, maps_url: mapsUrl, venue_name: venueName }));
    setPlaceQuery(place.display_name);
    setPlaceSuggestions([]);
  };

    const handleSaveColor = async (color: string) => {
    setAccentColor(color);
    setColorSaving(true);
    try {
      await fetch("/api/admin/color", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accent_color: color }),
      });
      toast.success("Colore salvato!");
    } catch {
      toast.error("Errore salvataggio colore");
    } finally {
      setColorSaving(false);
    }
  };

  const resetForm = () => {
    setShowForm(false);
    setEditingEvent(null);
    setNotifyOnPublish(false);
    setFormData({
    title: "",
      details: "",
      price: "free",
      flyer_url: "",
      flyer_ratio: "16:9",
      maps_url: "",
      venue_name: "",
      is_popular: false,
      organizer: "Rumba Liguria",
        event_date: "",
        event_date_iso: "",
          event_time: "",
          event_time_end: "",
          max_tickets: "",
            max_per_person: "",
            dress_code: "",
            min_age: "",
        publish_at: "",
        sale_start: "",
        sale_end: "",
        archive_at: "",
        promo_enabled: false,
        promo_group: "3",
        promo_free: "1",
        unlisted: false,
        });
      setPlaceQuery("");
      setPlaceSuggestions([]);
      setManualLinkMode(false);
      setFormTicketTypes([]);
    };

  // Evita el parpadeo del login al refrescar: no renderizamos nada hasta haber
  // leído la sesión de sessionStorage.
  if (!authChecked) {
    return <div className="theme-admin min-h-screen bg-background" />;
  }

  if (!authenticated) {
    const ac = accentColor;
    return (
      <div className="theme-admin min-h-screen bg-black flex items-center justify-center p-4 relative overflow-hidden">
        <div className="absolute top-4 right-4 z-20">
          <ThemeToggle />
        </div>
        {/* Same night-club ambience as the public site's Hero */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          <div className="absolute -top-24 -left-16 w-[320px] sm:w-[480px] h-[320px] sm:h-[480px] rounded-full blur-[110px] sm:blur-[140px]" style={{ background: "rgba(139,92,246,0.28)" }} />
          <div className="absolute -bottom-24 -right-16 w-[320px] sm:w-[480px] h-[320px] sm:h-[480px] rounded-full blur-[110px] sm:blur-[140px]" style={{ background: "rgba(236,72,153,0.25)" }} />
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[400px] sm:w-[600px] h-[400px] sm:h-[600px] rounded-full blur-[150px]" style={{ background: `${ac}12` }} />
        </div>

        <div
          className="admin-login-card w-full max-w-md rounded-2xl p-6 sm:p-8 relative z-10 animate-fade-in"
          style={{ background: isLightTheme ? "rgba(255,255,255,0.92)" : "rgba(10,10,18,0.7)", backdropFilter: "blur(20px)", border: `1px solid ${ac}40`, boxShadow: `0 0 40px ${ac}15` }}
        >
            <div className="flex items-center justify-center mb-5">
              <Image
                src="https://slelguoygbfzlpylpxfs.supabase.co/storage/v1/render/image/public/project-uploads/659b52a5-69ae-4783-b222-bf54f8c81855/logo-1771260580239.png?width=8000&height=8000&resize=contain"
                alt="Rumba Liguria"
                width={64}
                height={64}
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-full object-contain"
                style={{ filter: `drop-shadow(0 0 16px ${ac}80)` }}
              />
            </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-center mb-1">
            <span className="text-foreground">Rumba</span> <span style={{ color: ac }}>Liguria</span>
          </h2>
          <p className="text-center text-gray-500 text-xs sm:text-sm mb-6 tracking-[0.2em] uppercase">Area Riservata</p>

          {loginStep === "credentials" && (
          <div className="space-y-4">
            <div>
              <label className="text-sm text-gray-400 mb-1 block">Username</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none transition-all text-base"
                onFocus={(e) => (e.currentTarget.style.borderColor = `${ac}66`)}
                onBlur={(e) => (e.currentTarget.style.borderColor = "")}
                placeholder="Username"
              />
            </div>
            <div>
                <label className="text-sm text-gray-400 mb-1 block">Password</label>
                <div className="relative">
                  <input
                    type={showLoginPass ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleLogin()}
                    className="w-full px-4 py-3 pr-12 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none transition-all text-base"
                    onFocus={(e) => (e.currentTarget.style.borderColor = `${ac}66`)}
                    onBlur={(e) => (e.currentTarget.style.borderColor = "")}
                    placeholder="Password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPass(!showLoginPass)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-500 hover:text-gray-300 transition-colors"
                  >
                    {showLoginPass ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
            <button
              onClick={handleLogin}
              disabled={loginLoading}
              className="btn-shine w-full py-3.5 sm:py-3 rounded-xl text-white font-semibold transition-all duration-300 disabled:opacity-50 text-base active:scale-[0.98]"
              style={{ background: ac, boxShadow: `0 0 24px ${ac}40` }}
            >
              {loginLoading ? "Accesso..." : "Accedi"}
            </button>
          </div>
          )}

          {loginStep === "channel" && (
            <div className="space-y-3">
              <p className="text-sm text-gray-400 text-center mb-1">Come vuoi ricevere il codice di verifica?</p>
              {twoFAChannels.includes("email") && (
                <button
                  onClick={() => requestCode("email")}
                  disabled={twoFASending}
                  className="w-full flex items-center gap-3 p-4 rounded-xl bg-white/5 border border-white/10 hover:border-white/25 transition-all text-left disabled:opacity-50"
                >
                  <Mail size={20} style={{ color: ac }} />
                  <div>
                    <p className="text-white font-semibold text-sm">Email</p>
                    <p className="text-gray-500 text-xs">{twoFAMasked.email}</p>
                  </div>
                </button>
              )}
              {twoFAChannels.includes("whatsapp") && (
                <button
                  onClick={() => requestCode("whatsapp")}
                  disabled={twoFASending}
                  className="w-full flex items-center gap-3 p-4 rounded-xl bg-white/5 border border-white/10 hover:border-white/25 transition-all text-left disabled:opacity-50"
                >
                  <MessageCircle size={20} className="text-green-400" />
                  <div>
                    <p className="text-white font-semibold text-sm">WhatsApp</p>
                    <p className="text-gray-500 text-xs">{twoFAMasked.phone}</p>
                  </div>
                </button>
              )}
              <button
                onClick={() => { setLoginStep("credentials"); setPassword(""); }}
                className="w-full text-xs text-gray-500 hover:text-gray-300 pt-1"
              >
                ← Torna indietro
              </button>
            </div>
          )}

          {loginStep === "code" && (
            <div className="space-y-4">
              <p className="text-sm text-gray-400 text-center">Inserisci il codice a 6 cifre che ti abbiamo inviato. Scade tra 10 minuti.</p>
              <input
                type="text"
                inputMode="numeric"
                autoFocus
                maxLength={6}
                value={twoFACode}
                onChange={(e) => setTwoFACode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                onKeyDown={(e) => e.key === "Enter" && twoFACode.length === 6 && verifyCode()}
                className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white text-center text-2xl tracking-[0.5em] focus:outline-none transition-all"
                onFocus={(e) => (e.currentTarget.style.borderColor = `${ac}66`)}
                onBlur={(e) => (e.currentTarget.style.borderColor = "")}
                placeholder="••••••"
              />
              <button
                onClick={verifyCode}
                disabled={twoFASending || twoFACode.length !== 6}
                className="btn-shine w-full py-3.5 sm:py-3 rounded-xl text-white font-semibold transition-all duration-300 disabled:opacity-50 text-base active:scale-[0.98]"
                style={{ background: ac, boxShadow: `0 0 24px ${ac}40` }}
              >
                {twoFASending ? "Verifica..." : "Verifica e accedi"}
              </button>
              <button
                onClick={() => setLoginStep(twoFAChannels.length > 1 ? "channel" : "credentials")}
                className="w-full text-xs text-gray-500 hover:text-gray-300"
              >
                Non hai ricevuto il codice? Riprova
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ─── Datos derivados para la barra lateral (Prossimo evento) ───
  // El resto de derivaciones de la Panoramica viven ahora en <OverviewTab/>.
  const activeEvents = events.filter((e) => !e.archived);
  const upcomingEvents = [...activeEvents]
    .filter((e) => !e.event_date_iso || e.event_date_iso >= new Date().toISOString().slice(0, 10))
    .sort((a, b) => (a.event_date_iso || "9999").localeCompare(b.event_date_iso || "9999"))
    .slice(0, 5);
  const nextEvent = upcomingEvents[0];

  return (
    <div className="theme-admin min-h-screen bg-background text-foreground relative">

      {/* Admin Header */}
      <header className="admin-header sticky top-0 z-50 backdrop-blur-xl bg-background/80">
        <div className="max-w-6xl mx-auto px-3 sm:px-4 py-3 sm:py-4 flex items-center justify-between">
            <div className="flex items-center gap-2 sm:gap-3">
              <Image
                src="https://slelguoygbfzlpylpxfs.supabase.co/storage/v1/render/image/public/project-uploads/659b52a5-69ae-4783-b222-bf54f8c81855/logo-1771260580239.png?width=8000&height=8000&resize=contain"
                alt="Rumba Liguria"
                width={40}
                height={40}
                className="w-8 h-8 sm:w-10 sm:h-10 rounded-full object-contain flex-shrink-0"
              />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-lg font-bold tracking-tight text-foreground truncate">Rumba Liguria</h1>
              <p className="text-[10px] sm:text-xs font-medium text-muted-foreground">Pannello di controllo</p>
            </div>
          </div>
            <div className="flex items-center gap-1 sm:gap-1.5">
              <ThemeToggle className="!w-8 !h-8 sm:!w-9 sm:!h-9" />
              <button
                onClick={() => setShowScanEventPicker(true)}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg text-xs sm:text-sm font-medium text-white transition-all active:scale-95"
                style={{ background: accentColor }}
                title="Scansiona QR"
              >
                <Camera size={14} />
                <span className="hidden xs:inline">Scan</span>
              </button>
              <a
                href="/"
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent transition-all text-xs sm:text-sm"
              >
                <Eye size={14} />
                <span className="hidden xs:inline">Sito</span>
              </a>
            <button
              onClick={handleLogout}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg text-muted-foreground hover:text-red-500 dark:hover:text-red-400 hover:bg-accent transition-all text-xs sm:text-sm"
            >
              <LogOut size={14} />
              <span className="hidden xs:inline">Esci</span>
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-3 sm:px-4 py-4 sm:py-6 relative z-10 lg:flex lg:gap-6 lg:items-start">

        {/* ─── Sidebar nav — desktop only ─── */}
        <nav className="admin-sidebar hidden lg:block w-56 flex-shrink-0 sticky top-20 space-y-1">
          {([
            { key: "events", icon: Calendar, label: "Eventi" },
            { key: "users", icon: Users, label: "Utenti" },
            { key: "reservations", icon: Ticket, label: "Prenotazioni" },
            { key: "overview", icon: BarChart2, label: "Panoramica" },
            { key: "gallery", icon: Images, label: "Galleria" },
            { key: "rentals", icon: Package, label: rentalConfig.button_name || "Noleggio" },
            { key: "cards", icon: CreditCard, label: "Tessere" },
            { key: "settings", icon: Settings, label: "Impostazioni" },
          ] as const).map(({ key, icon: Icon, label }) => (
            <button
              key={key}
              onClick={() => { setActiveTab(key); if (key === "users") fetchUsers(); else if (key === "gallery") fetchHeroPhotos(); else if (key === "settings") fetchSecurity(); }}
              className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                activeTab === key
                  ? "text-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
              style={activeTab === key ? { background: `${accentColor}20`, border: `1px solid ${accentColor}40` } : { border: "1px solid transparent" }}
            >
              <Icon size={16} style={activeTab === key ? { color: accentColor } : undefined} />
              {label}
            </button>
          ))}

          {/* Prossimo evento — real data, not a promo mock-up */}
          {nextEvent && (
            <div className="mt-4 rounded-xl overflow-hidden border border-border">
              {nextEvent.flyer_url && (
                <div className="relative w-full h-24">
                  <Image src={nextEvent.flyer_url} alt="" fill sizes="224px" className="object-cover" />
                </div>
              )}
              <div className="p-3">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">Prossimo evento</p>
                <p className="text-sm font-bold text-foreground truncate">{nextEvent.title}</p>
                <p className="text-xs text-muted-foreground mb-2">{nextEvent.event_date || "—"}</p>
                <button
                  onClick={() => { setActiveTab("events"); }}
                  className="w-full py-1.5 rounded-lg text-xs font-semibold text-white transition-all"
                  style={{ background: accentColor }}
                >
                  Gestisci
                </button>
              </div>
            </div>
          )}
        </nav>

        <div className="min-w-0 flex-1">

        {/* Tabs — mobile/tablet only, sidebar takes over on desktop */}
        <div className="flex lg:hidden gap-1.5 sm:gap-2 mb-4 sm:mb-6 overflow-x-auto pb-1 scrollbar-none">
          {([
            { key: "events", icon: Calendar, label: "Eventi" },
            { key: "users", icon: Users, label: "Utenti" },
            { key: "reservations", icon: Ticket, label: "Prenotazioni" },
            { key: "overview", icon: BarChart2, label: "Panoramica" },
            { key: "gallery", icon: Images, label: "Galleria" },
            { key: "rentals", icon: Package, label: rentalConfig.button_name || "Noleggio" },
            { key: "cards", icon: CreditCard, label: "Tessere" },
            { key: "settings", icon: Settings, label: "Impostazioni" },
          ] as const).map(({ key, icon: Icon, label }) => (
            <button
              key={key}
              onClick={() => { setActiveTab(key); if (key === "users") fetchUsers(); else if (key === "gallery") fetchHeroPhotos(); else if (key === "settings") fetchSecurity(); }}
              className={`flex-shrink-0 flex items-center gap-1.5 px-3 sm:px-4 py-2.5 sm:py-2 rounded-lg text-xs sm:text-sm font-medium transition-all border ${
                activeTab === key
                  ? "text-foreground"
                  : "text-muted-foreground border-transparent hover:bg-accent hover:text-foreground"
              }`}
              style={activeTab === key ? { background: `${accentColor}18`, borderColor: `${accentColor}40` } : undefined}
            >
              <Icon size={14} style={activeTab === key ? { color: accentColor } : undefined} />
              {label}
            </button>
          ))}
        </div>

        {/* ─── Panoramica (Overview) Tab ─── */}
        {activeTab === "overview" && (
          <OverviewTab
            events={events}
            reservations={reservations}
            users={users}
            galleryCount={gallery.length}
            vipCodesCount={vipCodesCount}
            clientCardsCount={clientCardsCount}
            accentColor={accentColor}
            isLightTheme={isLightTheme}
            onNewEvent={() => { resetForm(); setShowForm(true); setActiveTab("events"); }}
            onOpenScanner={() => setShowScanEventPicker(true)}
            onGoToTab={(tab) => setActiveTab(tab)}
          />
        )}

        {/* ─── Events Tab ─── */}
        {activeTab === "events" && (
          <>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base sm:text-lg font-bold">Eventi ({events.filter(e => !e.archived).length}/50)</h2>
                {events.filter(e => !e.archived).length < 50 && (
                  <button
                    onClick={() => { resetForm(); setShowForm(true); }}
                    className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-500 transition-all text-xs sm:text-sm font-medium glow-blue-sm active:scale-95"
                  >
                    <Plus size={14} />
                    <span className="hidden xs:inline">Nuovo</span> Evento
                  </button>
                )}
              </div>

            {/* ─── VIP Code Generator ─── */}
            <button
              onClick={() => setShowVipSection(!showVipSection)}
              className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white font-medium hover:bg-white/10 transition-all mb-4"
            >
              <span className="flex items-center gap-2 text-sm">
                <Star size={16} className="text-yellow-400" />
                🎟️ Genera Codici VIP
              </span>
              <span className={`text-xs text-gray-400 transition-transform ${showVipSection ? "rotate-180" : ""}`}>▼</span>
            </button>
            {showVipSection && (
              <div className="p-4 rounded-xl bg-white/5 border border-yellow-500/20 mb-4">
                <div className="flex items-end gap-3 mb-3">
                  <div className="flex-1">
                    <label className="text-xs text-gray-400 mb-1 block">Evento</label>
                    <select
                      value={vipEventId}
                      onChange={(e) => setVipEventId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-yellow-500/40 [color-scheme:dark]"
                    >
                      <option value="">Seleziona evento</option>
                      {events.filter(e => !e.archived).map(ev => (
                        <option key={ev.id} value={ev.id}>{ev.title}</option>
                      ))}
                    </select>
                  </div>
                  <div className="w-20">
                    <label className="text-xs text-gray-400 mb-1 block">Quantità</label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={vipCountInput}
                      onChange={(e) => setVipCountInput(e.target.value)}
                      onBlur={() => setVipCountInput(String(Math.max(1, Math.min(50, parseInt(vipCountInput) || 1))))}
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-center text-sm focus:outline-none [color-scheme:dark]"
                    />
                  </div>
                  <div className="flex-1">
                    <label className="text-xs text-gray-400 mb-1 block">Nome (opzionale)</label>
                    <input
                      type="text"
                      value={vipName}
                      onChange={(e) => setVipName(e.target.value)}
                      placeholder="es. Mario Rossi"
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-gray-600 focus:outline-none [color-scheme:dark]"
                    />
                  </div>
                  <button
                    onClick={async () => {
                      if (!vipEventId) { toast.error("Seleziona un evento"); return; }
                      const count = Math.max(1, Math.min(50, parseInt(vipCountInput) || 1));
                      setVipCountInput(String(count));
                      setVipGenerating(true);
                      try {
                        const res = await fetch("/api/reservations/vip", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ event_id: vipEventId, count, name: vipName.trim() }),
                        });
                        const d = await res.json();
                        if (res.ok) {
                          setVipCodes(d.codes || []);
                          toast.success(`${d.count} codici VIP generati!`);
                          fetchVipStatus();
                        } else toast.error(d.error || "Errore");
                      } catch { toast.error("Errore"); }
                      finally { setVipGenerating(false); }
                    }}
                    disabled={vipGenerating}
                    className="px-4 py-2.5 rounded-xl bg-yellow-600 text-white font-semibold text-sm hover:bg-yellow-500 transition-all disabled:opacity-50"
                  >
                    {vipGenerating ? "..." : "Genera"}
                  </button>
                </div>
                {vipCodes.length > 0 && (
                  <div className="mt-2">
                    {vipCodes.length > 1 && (
                      <button
                        onClick={handleDownloadAllVip}
                        disabled={vipDownloadingAll}
                        className="w-full mb-3 py-2.5 rounded-xl bg-yellow-600 text-white font-semibold text-sm hover:bg-yellow-500 transition-all disabled:opacity-50 flex items-center justify-center gap-1.5"
                      >
                        {vipDownloadingAll ? "..." : `⬇️ Scarica tutti (${vipCodes.length})`}
                      </button>
                    )}
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {vipCodes.map((item) => {
                        const origin = typeof window !== "undefined" ? window.location.origin : "https://rumbaliguria.com";
                        const url = `${origin}/verify/${item.code}`;
                        return (
                          <div key={item.code} className="flex flex-col items-center gap-2 p-3 rounded-xl bg-white/5 border border-yellow-500/20">
                            <div className="relative">
                              <QRCodeSVG value={url} fgColor="#d4a017" size={120} />
                              <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white border-2 border-yellow-600 flex items-center justify-center text-xs font-bold text-[#111111]">
                                {item.vip_number}
                              </span>
                            </div>
                            <span className="text-[9px] font-mono text-gray-400 truncate w-full text-center">{vipName || "—"}</span>
                            <button
                              onClick={async () => {
                                try {
                                  const canvas = await drawVipQRCanvas(url, item.vip_number);
                                  const shared = await shareOrDownloadCanvas(canvas, `vip-${item.vip_number}-${item.code}.png`, "Codice VIP Rumba Liguria");
                                  if (!shared) toast.success("QR scaricato!");
                                } catch { toast.error("Errore download"); }
                              }}
                              className="w-full py-1.5 rounded-lg bg-yellow-500/20 text-yellow-400 hover:bg-yellow-500/30 transition-all text-[10px] font-medium"
                            >Scarica QR Oro #{item.vip_number}</button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="mt-4 pt-4 border-t border-white/10">
                  <button
                    onClick={fetchVipStatus}
                    disabled={vipStatusLoading || !vipEventId}
                    className="w-full py-2.5 rounded-xl bg-white/5 border border-white/10 text-gray-300 hover:bg-white/10 transition-all text-sm font-medium disabled:opacity-50"
                  >
                    {vipStatusLoading ? "Caricamento..." : "👀 Vedi stato ingressi VIP di questo evento"}
                  </button>
                  {vipStatusList.length > 0 && (
                    <>
                      <div className="flex items-center justify-between mt-3 gap-2">
                        <label className="flex items-center gap-1.5 text-xs text-gray-400 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={vipSelectedCodes.size > 0 && vipSelectedCodes.size === vipStatusList.length}
                            onChange={(e) => setVipSelectedCodes(e.target.checked ? new Set(vipStatusList.map((r) => r.code)) : new Set())}
                            className="w-3.5 h-3.5 accent-red-500"
                          />
                          Seleziona tutti ({vipStatusList.length})
                        </label>
                        <div className="flex items-center gap-2">
                          {vipSelectedCodes.size > 0 && (
                            <button
                              onClick={handleDownloadSelectedVip}
                              disabled={vipDownloadingAll}
                              className="py-1.5 px-3 rounded-full bg-yellow-500/15 text-yellow-400 hover:bg-yellow-500/25 transition-all text-xs font-medium disabled:opacity-50 flex items-center gap-1.5"
                            >
                              <Download size={12} />
                              {vipDownloadingAll ? "..." : `Scarica selezionati (${vipSelectedCodes.size})`}
                            </button>
                          )}
                          {vipSelectedCodes.size > 0 && (
                            <button
                              onClick={handleDeleteSelectedVip}
                              disabled={vipBulkDeleting}
                              className="py-1.5 px-3 rounded-full bg-red-500/15 text-red-400 hover:bg-red-500/25 transition-all text-xs font-medium disabled:opacity-50 flex items-center gap-1.5"
                            >
                              <Trash2 size={12} />
                              {vipBulkDeleting ? "Eliminazione..." : `Elimina selezionati (${vipSelectedCodes.size})`}
                            </button>
                          )}
                          {vipStatusList.some((r) => r.status === "cancelled") && (
                            <button
                              onClick={handleDeleteAllCancelledVip}
                              disabled={vipBulkDeleting}
                              className="py-1.5 px-3 rounded-full bg-white/5 text-gray-400 hover:text-red-400 hover:bg-red-500/10 transition-all text-xs font-medium disabled:opacity-50 flex items-center gap-1.5"
                            >
                              {vipBulkDeleting ? "..." : `Annullati (${vipStatusList.filter((r) => r.status === "cancelled").length})`}
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="mt-2 space-y-1.5 max-h-72 overflow-y-auto">
                        {vipStatusList
                          .slice()
                          .sort((a, b) => (a.vip_number ?? 0) - (b.vip_number ?? 0))
                          .map((r) => (
                            <div
                              key={r.id}
                              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs ${
                                r.status === "used"
                                  ? "bg-green-500/10 border border-green-500/20"
                                  : r.status === "cancelled"
                                  ? "bg-red-500/10 border border-red-500/20 opacity-60"
                                  : "bg-white/5 border border-white/10"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={vipSelectedCodes.has(r.code)}
                                onChange={(e) => setVipSelectedCodes((prev) => {
                                  const next = new Set(prev);
                                  if (e.target.checked) next.add(r.code);
                                  else next.delete(r.code);
                                  return next;
                                })}
                                className="flex-shrink-0 w-3.5 h-3.5 accent-red-500"
                              />
                              <span className="font-mono font-bold text-yellow-400 flex-shrink-0">#{r.vip_number ?? "—"}</span>
                              <span className="text-gray-300 truncate flex-1">{r.user_name || "—"}</span>
                              <span className={`flex-shrink-0 ${r.status === "used" ? "text-green-400" : r.status === "cancelled" ? "text-red-400" : "text-gray-500"}`}>
                                {r.status === "used" ? "✅ Entrato" : r.status === "cancelled" ? "🚫 Annullato" : "⏳ In attesa"}
                              </span>
                              <button
                                onClick={() => handleDownloadOneVip(r.code, r.vip_number)}
                                title="Scarica QR"
                                className="flex-shrink-0 p-1 rounded-full text-gray-500 hover:text-yellow-400 hover:bg-yellow-500/10 transition-all"
                              >
                                <Download size={12} />
                              </button>
                              <button
                                onClick={() => handleDeleteVipCode(r.code)}
                                disabled={vipDeletingCode === r.code}
                                title="Elimina questo codice"
                                className="flex-shrink-0 p-1 rounded-full text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-all disabled:opacity-50"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          ))}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* ─── Vendita in Contanti ─── */}
            <button
              onClick={() => setShowCashSaleSection(!showCashSaleSection)}
              className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white font-medium hover:bg-white/10 transition-all mb-4"
            >
              <span className="flex items-center gap-2 text-sm">
                💶 Vendita in Contanti
              </span>
              <span className={`text-xs text-gray-400 transition-transform ${showCashSaleSection ? "rotate-180" : ""}`}>▼</span>
            </button>
            {showCashSaleSection && (
              <div className="p-4 rounded-xl bg-white/5 border border-green-500/20 mb-4">
                <p className="text-[11px] text-gray-500 mb-3">
                  Per quando vendi tu stesso un biglietto (es. con uno sconto che hai negoziato di persona) — in contanti
                  di persona, o con un link di pagamento se paga con carta a distanza. Genera biglietti veri — contano
                  nel limite di posti dell&apos;evento.
                </p>
                <div className="flex gap-2 mb-4">
                  <button
                    onClick={() => { setCashSaleMethod("contanti"); setCustomPaymentLink(null); }}
                    className={`flex-1 py-2 rounded-xl text-sm font-medium border transition-all ${
                      cashSaleMethod === "contanti"
                        ? "bg-green-500/15 border-green-500/40 text-green-400"
                        : "bg-white/5 border-white/10 text-gray-400 hover:border-white/20"
                    }`}
                  >
                    💶 Contanti
                  </button>
                  <button
                    onClick={() => { setCashSaleMethod("carta"); setCashSaleCodes([]); }}
                    className={`flex-1 py-2 rounded-xl text-sm font-medium border transition-all ${
                      cashSaleMethod === "carta"
                        ? "bg-blue-500/15 border-blue-500/40 text-blue-400"
                        : "bg-white/5 border-white/10 text-gray-400 hover:border-white/20"
                    }`}
                  >
                    💳 Carta (link online)
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
                  <div className="col-span-2 sm:col-span-1">
                    <label className="text-xs text-gray-400 mb-1 block">Evento</label>
                    <select
                      value={cashSaleEventId}
                      onChange={(e) => setCashSaleEventId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-green-500/40 [color-scheme:dark]"
                    >
                      <option value="">Seleziona evento</option>
                      {events.filter(e => !e.archived).map(ev => (
                        <option key={ev.id} value={ev.id}>{ev.title}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-gray-400 mb-1 block">Quantità</label>
                    <input
                      type="number"
                      min={1}
                      max={cashSaleMethod === "carta" ? 500 : 20}
                      value={cashSaleCountInput}
                      onChange={(e) => setCashSaleCountInput(e.target.value)}
                      onBlur={() => {
                        const max = cashSaleMethod === "carta" ? 500 : 20;
                        setCashSaleCountInput(String(Math.max(1, Math.min(max, parseInt(cashSaleCountInput) || 1))));
                      }}
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-center text-sm focus:outline-none [color-scheme:dark]"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-gray-400 mb-1 block">Prezzo totale (€)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={cashSalePrice}
                      onChange={(e) => setCashSalePrice(e.target.value)}
                      placeholder="es. 18"
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-gray-600 focus:outline-none focus:border-green-500/40 [color-scheme:dark]"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-gray-400 mb-1 block">Nome cliente</label>
                    <input
                      type="text"
                      value={cashSaleName}
                      onChange={(e) => setCashSaleName(e.target.value)}
                      placeholder="opzionale"
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-gray-600 focus:outline-none [color-scheme:dark]"
                    />
                  </div>
                </div>
                {cashSaleMethod === "carta" && (
                  <div
                    onClick={() => setCashSaleFeesToBuyer((v) => !v)}
                    className="flex items-center gap-2.5 p-2.5 rounded-lg cursor-pointer bg-white/5 border border-white/10 mb-3"
                  >
                    <div className={`w-9 h-5 rounded-full transition-all flex-shrink-0 ${cashSaleFeesToBuyer ? "bg-blue-500" : "bg-white/10"}`}>
                      <div className={`w-4 h-4 bg-white rounded-full transition-all mt-0.5 ${cashSaleFeesToBuyer ? "translate-x-4" : "translate-x-0.5"}`} />
                    </div>
                    <span className="text-xs text-gray-300">Il cliente paga anche la commissione Stripe</span>
                  </div>
                )}
                {cashSaleMethod === "carta" && (
                  <div className="mb-3">
                    <label className="text-xs text-gray-400 mb-1 block">Termini e condizioni (opzionale)</label>
                    <textarea
                      value={cashSaleTerms}
                      onChange={(e) => setCashSaleTerms(e.target.value)}
                      placeholder="es. In caso di smarrimento del biglietto non è previsto rimborso."
                      rows={2}
                      maxLength={1000}
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 resize-none"
                    />
                    <p className="text-[10px] text-gray-600 mt-1">Il cliente dovrà accettarli nella pagina di pagamento Stripe.</p>
                  </div>
                )}
                <div className="flex items-end gap-3 mb-1">
                  <div className="flex-1">
                    <label className="text-xs text-gray-400 mb-1 block">
                      Email cliente {cashSaleMethod === "carta" ? "(obbligatoria, per mandargli il link e poi il biglietto)" : "(opzionale, per mandargli anche il biglietto via email)"}
                    </label>
                    <input
                      type="email"
                      value={cashSaleEmail}
                      onChange={(e) => setCashSaleEmail(e.target.value)}
                      placeholder="mario@email.com"
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-gray-600 focus:outline-none [color-scheme:dark]"
                    />
                  </div>
                  {cashSaleMethod === "carta" ? (
                    <button
                      onClick={handleGenerateCustomLink}
                      disabled={cashSaleGenerating}
                      className="px-4 py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm hover:bg-blue-500 transition-all disabled:opacity-50 flex-shrink-0"
                    >
                      {cashSaleGenerating ? "..." : "Genera link di pagamento"}
                    </button>
                  ) : (
                    <button
                      onClick={handleGenerateCashSale}
                      disabled={cashSaleGenerating}
                      className="px-4 py-2.5 rounded-xl bg-green-600 text-white font-semibold text-sm hover:bg-green-500 transition-all disabled:opacity-50 flex-shrink-0"
                    >
                      {cashSaleGenerating ? "..." : "Vendi e genera"}
                    </button>
                  )}
                </div>

                {customPaymentLink && (
                  <div className="mt-3 p-3 rounded-xl bg-blue-500/10 border border-blue-500/25 space-y-2">
                    <p className="text-xs text-blue-300 font-medium">✅ Link pronto — mandalo al cliente:</p>
                    <div className="flex items-center gap-2">
                      <input
                        readOnly
                        value={customPaymentLink}
                        onClick={(e) => (e.target as HTMLInputElement).select()}
                        className="flex-1 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-gray-300 text-xs font-mono"
                      />
                      <button
                        onClick={() => { navigator.clipboard.writeText(customPaymentLink); toast.success("Link copiato!"); }}
                        className="px-3 py-2 rounded-lg bg-white/10 text-white text-xs font-medium hover:bg-white/20 transition-all flex-shrink-0"
                      >
                        Copia
                      </button>
                    </div>
                    <button
                      onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(customPaymentLink)}`, "_blank")}
                      className="w-full py-2 rounded-lg bg-green-600/20 text-green-400 text-xs font-medium hover:bg-green-600/30 transition-all flex items-center justify-center gap-1.5"
                    >
                      <MessageCircle size={13} /> Condividi su WhatsApp
                    </button>
                  </div>
                )}

                {cashSaleCodes.length > 0 && (
                  <div className="mt-3">
                    {cashSaleCodes.length > 1 && (
                      <button
                        onClick={handleDownloadAllCashSale}
                        disabled={cashSaleDownloadingAll}
                        className="w-full mb-3 py-2.5 rounded-xl bg-green-600 text-white font-semibold text-sm hover:bg-green-500 transition-all disabled:opacity-50 flex items-center justify-center gap-1.5"
                      >
                        {cashSaleDownloadingAll ? "..." : `⬇️ Scarica tutti (${cashSaleCodes.length})`}
                      </button>
                    )}
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {cashSaleCodes.map((item) => {
                        const origin = typeof window !== "undefined" ? window.location.origin : "https://rumbaliguria.com";
                        const url = `${origin}/verify/${item.code}`;
                        return (
                          <div key={item.code} className="flex flex-col items-center gap-2 p-3 rounded-xl bg-white/5 border border-green-500/20">
                            <div className="p-1.5 bg-white rounded-lg">
                              <QRCodeSVG value={url} size={110} />
                            </div>
                            <span className="text-[9px] font-mono text-gray-500 truncate w-full text-center">{item.code}</span>
                            <button
                              onClick={() => handleDownloadOneCashSale(item.code)}
                              className="w-full py-1.5 rounded-lg bg-green-500/20 text-green-400 hover:bg-green-500/30 transition-all text-[10px] font-medium"
                            >Scarica QR</button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ─── Premios por evento ─── */}
            <button
              onClick={() => setShowPrizeSection(!showPrizeSection)}
              className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white font-medium hover:bg-white/10 transition-all mb-4"
            >
              <span className="flex items-center gap-2 text-sm">
                🎁 Premios e Avvisi
              </span>
              <span className={`text-xs text-gray-400 transition-transform ${showPrizeSection ? "rotate-180" : ""}`}>▼</span>
            </button>
            {showPrizeSection && (
              <div className="p-4 rounded-xl bg-white/5 border border-pink-500/20 mb-4">
                <p className="text-[11px] text-gray-500 mb-3">
                  Elegí si es un regalo (se entrega al escanear QR o tessera en un evento) o un aviso importante
                  (se manda directo por correo, sin depender de ninguna fiesta) — y a quién se lo mandás: una
                  persona, una categoría entera, o todos.
                </p>
                <div className="mb-3 flex gap-2">
                  <button
                    onClick={() => setPrizeType("regalo")}
                    className={`flex-1 py-2 rounded-xl text-xs font-semibold transition-all ${prizeType === "regalo" ? "bg-pink-600 text-white" : "bg-white/5 text-gray-400 border border-white/10"}`}
                  >
                    🎁 Regalo
                  </button>
                  <button
                    onClick={() => setPrizeType("aviso")}
                    className={`flex-1 py-2 rounded-xl text-xs font-semibold transition-all ${prizeType === "aviso" ? "bg-blue-600 text-white" : "bg-white/5 text-gray-400 border border-white/10"}`}
                  >
                    📢 Aviso Importante
                  </button>
                </div>

                <div className="mb-3">
                  <label className="text-xs text-gray-400 mb-1 block">A chi</label>
                  <div className="flex gap-1.5">
                    {([["single", "Una persona"], ["category", "Categoria"], ["all", "Tutti"], ["event", "Chi ha prenotato"]] as const).map(([key, label]) => (
                      <button
                        key={key}
                        onClick={() => setPrizeRecipientMode(key)}
                        className={`flex-1 py-2 rounded-lg text-[11px] font-medium transition-all ${prizeRecipientMode === key ? "bg-pink-500/20 text-pink-300 border border-pink-500/40" : "bg-white/5 text-gray-400 border border-white/10"}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {(prizeType === "regalo" || prizeRecipientMode === "event") && (
                  <div className="mb-3">
                    <label className="text-xs text-gray-400 mb-1 block">
                      {prizeRecipientMode === "event" ? "Evento (manda a chi ha prenotato qui)" : "Evento"}
                    </label>
                    <select
                      value={prizeEventId}
                      onChange={(e) => { setPrizeEventId(e.target.value); if (prizeType === "regalo") fetchEventPrizes(e.target.value); }}
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-pink-500/40 [color-scheme:dark]"
                    >
                      <option value="">Seleziona evento</option>
                      {events.filter(e => !e.archived).map(ev => (
                        <option key={ev.id} value={ev.id}>{ev.title}</option>
                      ))}
                    </select>
                    {prizeRecipientMode === "event" && prizeEventId && (
                      <p className="text-[10px] text-gray-600 mt-1">
                        {resolvePrizeRecipients().length} {resolvePrizeRecipients().length === 1 ? "destinatario" : "destinatari"}
                      </p>
                    )}
                  </div>
                )}

                {prizeRecipientMode === "category" && (
                  <div className="mb-3">
                    <label className="text-xs text-gray-400 mb-1 block">Categorie</label>
                    <div className="flex gap-1.5">
                      {["ERASMUS", "UNIVERSITARIO", "ALTRO", "TURISTA"].map((cat) => (
                        <button
                          key={cat}
                          onClick={() => setPrizeCategories(prev => prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat])}
                          className={`flex-1 py-2 rounded-lg text-[11px] font-medium transition-all ${prizeCategories.includes(cat) ? "bg-blue-500/20 text-blue-300 border border-blue-500/40" : "bg-white/5 text-gray-400 border border-white/10"}`}
                        >
                          {cat === "ERASMUS" ? "Erasmus" : cat === "UNIVERSITARIO" ? "Universitario" : cat === "ALTRO" ? "Altro" : "Turista"}
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-gray-600 mt-1">
                      {resolvePrizeRecipients().length} {resolvePrizeRecipients().length === 1 ? "destinatario" : "destinatari"}
                    </p>
                  </div>
                )}

                {prizeRecipientMode === "all" && (
                  <div className="mb-3 p-3 rounded-xl bg-white/5 border border-white/10 text-xs text-gray-400">
                    Verrà inviato a tutti: {resolvePrizeRecipients().length} {resolvePrizeRecipients().length === 1 ? "persona" : "persone"}.
                    <span className="block text-[10px] text-gray-600 mt-0.5">(i turisti non sono inclusi)</span>
                  </div>
                )}

                {prizeRecipientMode === "single" && (
                <div className="mb-3 relative">
                  <label className="text-xs text-gray-400 mb-1 block">Persona</label>
                  {prizeSelectedUser ? (
                    <div className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-pink-500/10 border border-pink-500/30 text-sm">
                      <span className="text-white truncate">{prizeSelectedUser.name || prizeSelectedUser.email}</span>
                      <button onClick={() => { setPrizeSelectedUser(null); setPrizeSearch(""); }} className="text-gray-400 hover:text-white flex-shrink-0 ml-2"><X size={14} /></button>
                    </div>
                  ) : (
                    <>
                      <input
                        value={prizeSearch}
                        onChange={(e) => setPrizeSearch(e.target.value)}
                        placeholder="Cerca per nome o email..."
                        className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-pink-500/40"
                      />
                      {prizeSearch.trim() && (() => {
                        // El buscador combina Utenti (cuenta o prenotazione) con las
                        // tessere que no tienen ninguna de las dos — si no, alguien
                        // que SOLO tiene tessera nunca aparecería acá para elegirlo.
                        const userEmails = new Set(users.map(u => u.email.toLowerCase()));
                        const cardOnly = Array.from(cardsByEmail.values())
                          .filter(c => c.email && !userEmails.has(c.email.toLowerCase()))
                          .map(c => ({ id: `card-${c.email}`, name: c.full_name, email: c.email as string }));
                        const pool = [...users, ...cardOnly];
                        const q = prizeSearch.toLowerCase();
                        const matches = pool.filter(u => {
                          // El nombre de Utenti (de la cuenta o de la prenotazione) puede
                          // ser más corto que el de la tessera (ej. sin el segundo
                          // apellido) — se busca en los dos para no perder el match.
                          const cardName = cardsByEmail.get(u.email.toLowerCase())?.full_name;
                          return (
                            (u.name && u.name.toLowerCase().includes(q)) ||
                            (cardName && cardName.toLowerCase().includes(q)) ||
                            u.email.toLowerCase().includes(q)
                          );
                        }).slice(0, 8);
                        return (
                        <div className="absolute z-10 mt-1 w-full max-h-48 overflow-y-auto rounded-xl bg-[#0a0a12] border border-white/10 shadow-lg">
                          {matches.map(u => (
                            <button
                              key={u.id}
                              onClick={() => { setPrizeSelectedUser({ name: u.name ?? null, email: u.email }); setPrizeSearch(""); }}
                              className="w-full text-left px-3 py-2 hover:bg-white/5 text-sm border-b border-white/5 last:border-0"
                            >
                              <span className="text-white block truncate">{u.name || u.email}</span>
                              <div className="flex items-center justify-between gap-2">
                                {u.name && <span className="text-gray-500 text-xs truncate">{u.email}</span>}
                                {cardsByEmail.has(u.email.toLowerCase()) && (
                                  <span className="flex-shrink-0 flex items-center gap-1 text-[10px] text-pink-400"><IdCard size={11} /> Tessera</span>
                                )}
                              </div>
                            </button>
                          ))}
                          {matches.length === 0 && (
                            <p className="px-3 py-2 text-xs text-gray-500">Nessun utente trovato</p>
                          )}
                        </div>
                        );
                      })()}
                    </>
                  )}
                </div>
                )}
                <div className="mb-3">
                  <label className="text-xs text-gray-400 mb-1 block">{prizeType === "regalo" ? "Cosa ha vinto" : "Messaggio"}</label>
                  <textarea
                    value={prizeDescription}
                    onChange={(e) => setPrizeDescription(e.target.value)}
                    placeholder={prizeType === "regalo" ? "es. Hai vinto uno shot gratis!" : "es. La festa di stasera cambia location..."}
                    rows={prizeType === "regalo" ? 2 : 4}
                    className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-gray-600 focus:outline-none focus:border-pink-500/40 resize-none"
                  />
                </div>
                <div className="mb-3">
                  <label className="text-xs text-gray-400 mb-1 block">Foto (opzionale)</label>
                  <div className="flex items-center gap-2">
                    {prizePhotoUrl && (
                      <Image src={prizePhotoUrl} alt="" width={48} height={48} className="w-12 h-12 rounded-lg object-cover flex-shrink-0" />
                    )}
                    <label className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/5 border border-dashed border-white/20 text-gray-400 text-xs cursor-pointer hover:border-pink-500/40 transition-all">
                      <Upload size={13} /> {prizeUploading ? "Caricamento..." : prizePhotoUrl ? "Cambia foto" : "Carica foto"}
                      <input type="file" accept="image/*" className="hidden" disabled={prizeUploading} onChange={(e) => e.target.files?.[0] && handleUploadPrizePhoto(e.target.files[0])} />
                    </label>
                  </div>
                </div>
                {prizeType === "regalo" && (
                <div className="mb-3">
                  <label className="text-xs text-gray-400 mb-1 block">Scadenza (vuoto = 24 ore da adesso)</label>
                  <input
                    type="datetime-local"
                    value={prizeExpiresAt}
                    onChange={(e) => setPrizeExpiresAt(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-pink-500/40 [color-scheme:dark]"
                  />
                  <p className="text-[10px] text-gray-600 mt-1">Dopo questa data/ora il premio non esce più scansionando.</p>
                </div>
                )}
                <button
                  onClick={handleSavePrize}
                  disabled={prizeSaving}
                  className="w-full py-2.5 rounded-xl bg-pink-600 text-white font-semibold text-sm hover:bg-pink-500 transition-all disabled:opacity-50 active:scale-95"
                >
                  {prizeSaving ? "Salvataggio..." : prizeType === "regalo" ? "Salva e avvisa" : "Invia avviso"}
                </button>

                {prizeWhatsapp ? (
                  <div className="mt-3 p-3 rounded-xl bg-green-500/10 border border-green-500/25 space-y-2">
                    <p className="text-xs text-green-300">✅ Inviato — email mandata a {prizeWhatsapp.name}.</p>
                    <a
                      href={prizeWhatsapp.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-green-600/90 text-white text-xs font-medium hover:bg-green-500 transition-all active:scale-95"
                    >
                      <MessageCircle size={14} /> Avvisa anche su WhatsApp
                    </a>
                  </div>
                ) : prizeSentSummary !== null && (
                  <div className="mt-3 p-3 rounded-xl bg-green-500/10 border border-green-500/25">
                    <p className="text-xs text-green-300">✅ Inviato a {prizeSentSummary} {prizeSentSummary === 1 ? "persona" : "persone"}.</p>
                  </div>
                )}

                {prizeType === "regalo" && prizeEventId && eventPrizes.length > 0 && (
                  <div className="mt-4 pt-3 border-t border-white/10 space-y-2">
                    <p className="text-[11px] text-gray-500">Premi per questo evento ({eventPrizes.length})</p>
                    {eventPrizes.map((p) => {
                      const expired = p.expires_at && new Date(p.expires_at) < new Date();
                      return (
                      <div key={p.id} className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-white/5 border border-white/10">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs text-gray-300 truncate">{p.email}</p>
                          <p className="text-xs text-pink-300 truncate">{p.description}</p>
                          <p className="text-[10px] text-gray-500">
                            {p.claimed_at ? "✅ Ritirato" : expired ? "⏰ Scaduto" : p.expires_at ? `Scade: ${new Date(p.expires_at).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Rome" })}` : ""}
                          </p>
                        </div>
                        <button onClick={() => handleDeletePrize(p.id)} className="p-1.5 rounded-lg text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-all flex-shrink-0"><Trash2 size={13} /></button>
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ─── Custom Links ─── */}
            <button
              onClick={() => setShowLinksSection(!showLinksSection)}
              className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white font-medium hover:bg-white/10 transition-all mb-4"
            >
              <span className="flex items-center gap-2 text-sm">
                🔗 Link Personalizzati
              </span>
              <span className={`text-xs text-gray-400 transition-transform ${showLinksSection ? "rotate-180" : ""}`}>▼</span>
            </button>
            {showLinksSection && (
              <div className="p-4 rounded-xl bg-white/5 border border-blue-500/20 mb-4">
                <p className="text-[11px] text-gray-500 mb-3">
                  Se il nome esiste già, il suo link viene riassegnato a questo evento (lo stesso link che hai già dato alla persona torna a funzionare, ora per il nuovo evento).
                </p>
                <div className="flex items-end gap-3 mb-3">
                  <div className="flex-1">
                    <label className="text-xs text-gray-400 mb-1 block">Evento</label>
                    <select
                      value={linkEventId}
                      onChange={(e) => setLinkEventId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40 [color-scheme:dark]"
                    >
                      <option value="">Seleziona evento</option>
                      {events.filter(e => !e.archived).map(ev => (
                        <option key={ev.id} value={ev.id}>{ev.title}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex-1">
                    <label className="text-xs text-gray-400 mb-1 block">Nome link</label>
                    <input
                      type="text"
                      value={linkName}
                      onChange={(e) => setLinkName(e.target.value)}
                      placeholder="es. Pepe"
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-gray-600 focus:outline-none [color-scheme:dark]"
                    />
                  </div>
                  <div className="w-24 flex-shrink-0">
                    <label className="text-xs text-gray-400 mb-1 block">PIN</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={linkPin}
                      onChange={(e) => setLinkPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="1234"
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-gray-600 focus:outline-none [color-scheme:dark]"
                    />
                  </div>
                  <button
                    onClick={async () => {
                      if (!linkEventId) { toast.error("Seleziona un evento"); return; }
                      if (!linkName.trim()) { toast.error("Inserisci un nome per il link"); return; }
                      if (!linkPin.trim()) { toast.error("Inserisci un PIN per il RR.PP."); return; }
                      setLinkGenerating(true);
                      try {
                        const res = await fetch("/api/custom-links", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ event_id: linkEventId, name: linkName.trim(), pin: linkPin.trim() }),
                        });
                        const d = await res.json();
                        if (res.ok) {
                          const origin = typeof window !== "undefined" ? window.location.origin : "https://rumbaliguria.com";
                          setGeneratedLink(`${origin}/?ref=${encodeURIComponent(linkName.trim())}`);
                          setGeneratedRrppLink(`${origin}/rrpp/${encodeURIComponent(linkName.trim())}`);
                          setGeneratedPin(linkPin.trim());
                          toast.success(d.reassigned ? "Link riassegnato a questo evento!" : "Link creato!");
                        } else toast.error(d.error || "Errore");
                      } catch { toast.error("Errore"); }
                      finally { setLinkGenerating(false); }
                    }}
                    disabled={linkGenerating}
                    className="px-4 py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm hover:bg-blue-500 transition-all disabled:opacity-50"
                  >
                    {linkGenerating ? "..." : "Crea"}
                  </button>
                </div>
                {generatedLink && (
                  <div className="space-y-2 mt-1">
                    <div>
                      <p className="text-[10px] text-gray-500 px-1 mb-1">1. Questo lo condividi per far prenotare la gente:</p>
                      <div className="p-2 rounded-lg bg-white/5 flex items-center gap-2">
                        <span className="text-[10px] text-gray-400 flex-1 truncate">{generatedLink}</span>
                        <button
                          onClick={() => { navigator.clipboard.writeText(generatedLink).then(() => toast.success("Link copiato!")); }}
                          className="px-2 py-1 rounded bg-blue-500/20 text-blue-400 text-[10px] font-medium hover:bg-blue-500/30"
                        >Copia link</button>
                      </div>
                    </div>
                    <div>
                      <p className="text-[10px] text-gray-500 px-1 mb-1">
                        2. Questo lo dai al RR.PP., insieme al PIN <span className="text-white font-bold font-mono">{generatedPin}</span>, per vedere le sue statistiche:
                      </p>
                      <div className="p-2 rounded-lg bg-white/5 flex items-center gap-2">
                        <span className="text-[10px] text-gray-400 flex-1 truncate">{generatedRrppLink}</span>
                        <button
                          onClick={() => { navigator.clipboard.writeText(generatedRrppLink).then(() => toast.success("Link copiato!")); }}
                          className="px-2 py-1 rounded bg-purple-500/20 text-purple-400 text-[10px] font-medium hover:bg-purple-500/30"
                        >Copia link</button>
                      </div>
                    </div>
                  </div>
                )}
                {/* Link Stats */}
                <div className="mt-4">
                  <p className="text-xs text-gray-400 mb-2 font-medium">📊 Statistiche Link</p>
                  {(() => {
                    // Grouped per RRPP name + event (not just name) — a link name
                    // can get reassigned across several events over time, and we
                    // want to know exactly how many people each one brought to
                    // each specific party, to know who to pay for which event.
                    const linkStats: Record<string, { name: string; total: number; used: number; eventId: string; eventTitle: string; archived: boolean; pin?: string | null; createdAt: string; list: Reservation[] }> = {};
                    // Primero se listan todos los links creados (fila "stub",
                    // user_email = __link__nombre__), aunque todavía no tengan
                    // ninguna reserva — así siempre se puede ver/cambiar su PIN.
                    reservations.forEach(r => {
                      if (r.user_email?.startsWith("__link__")) {
                        const key = `${r.user_name}::${r.event_id}`;
                        linkStats[key] = { name: r.user_name, total: 0, used: 0, eventId: r.event_id, eventTitle: r.events?.title || "", archived: !!r.events?.archived, pin: r.link_pin, createdAt: r.created_at, list: [] };
                      }
                    });
                    reservations.forEach(r => {
                      const refMatch = r.user_name.match(/\[ref:([^\]]+)\]/);
                      if (refMatch) {
                        const refName = refMatch[1];
                        const key = `${refName}::${r.event_id}`;
                        if (!linkStats[key]) linkStats[key] = { name: refName, total: 0, used: 0, eventId: r.event_id, eventTitle: r.events?.title || "", archived: !!r.events?.archived, pin: undefined, createdAt: r.created_at, list: [] };
                        linkStats[key].total += r.guest_count;
                        if (r.status === "used") linkStats[key].used += r.guest_count;
                        linkStats[key].list.push(r);
                      }
                    });
                    const all = Object.values(linkStats);
                    // El que reactivaste (o creaste) recién queda primero, sin
                    // importar la fecha de la fiesta — así lo ves de un vistazo
                    // apenas lo tocás, en vez de tener que buscarlo en la lista.
                    const active = all.filter(s => !s.archived).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
                    const archived = all.filter(s => s.archived);
                    if (all.length === 0) return <p className="text-xs text-gray-500">Nessun link creato ancora</p>;

                    // Archived stats are grouped by event — you open the event
                    // that already happened to see who brought how many people.
                    const archivedByEvent: Record<string, { eventTitle: string; entries: typeof archived }> = {};
                    archived.forEach((s) => {
                      if (!archivedByEvent[s.eventId]) archivedByEvent[s.eventId] = { eventTitle: s.eventTitle, entries: [] };
                      archivedByEvent[s.eventId].entries.push(s);
                    });
                    const archivedEvents = Object.entries(archivedByEvent);

                    return (
                      <>
                        {active.length === 0 ? (
                          <p className="text-xs text-gray-500">Nessun link per eventi attivi</p>
                        ) : (
                          <div className="space-y-1.5 max-h-40 overflow-y-auto">
                            {active.map((stats) => {
                              const pinKey = `${stats.name}::${stats.eventId}`;
                              return (
                              <div key={`${stats.name}::${stats.eventTitle}`} className="p-2 rounded-lg bg-white/5">
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <button
                                      onClick={() => setExpandedLinkKey(v => v === pinKey ? null : pinKey)}
                                      title="Vedi i link"
                                      className="p-1 rounded text-gray-500 hover:text-blue-400 hover:bg-white/5 flex-shrink-0"
                                    >
                                      <Link2 size={12} />
                                    </button>
                                    <span className="text-xs font-medium text-white truncate">{stats.name}</span>
                                    <span className="text-[9px] text-gray-500 truncate">{stats.eventTitle}</span>
                                  </div>
                                  <div className="flex items-center gap-2 flex-shrink-0">
                                    {editingPinKey !== pinKey && (
                                      <button
                                        onClick={() => { setEditingPinKey(pinKey); setPinDraft(""); }}
                                        className="text-[10px] text-gray-500 hover:text-blue-400 font-mono underline decoration-dotted"
                                        title="Cambia il PIN"
                                      >
                                        {stats.pin ? `PIN ${stats.pin}` : "Imposta PIN"}
                                      </button>
                                    )}
                                    <button
                                      onClick={() => stats.list.length > 0 && setLinkDrilldown({ name: stats.name, eventTitle: stats.eventTitle, list: stats.list })}
                                      disabled={stats.list.length === 0}
                                      title={stats.list.length > 0 ? "Vedi chi ha prenotato con questo link" : undefined}
                                      className={`flex items-center gap-2 ${stats.list.length === 0 ? "cursor-default" : ""}`}
                                    >
                                      <span className={`text-[10px] text-blue-400 ${stats.list.length > 0 ? "underline decoration-dotted" : ""}`}>{stats.total} prenot.</span>
                                      <span className={`text-[10px] text-green-400 ${stats.list.length > 0 ? "underline decoration-dotted" : ""}`}>{stats.used} entrati</span>
                                    </button>
                                  </div>
                                </div>
                                {editingPinKey === pinKey && (
                                  <div className="flex items-center gap-2 mt-2">
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      autoFocus
                                      value={pinDraft}
                                      onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, "").slice(0, 6))}
                                      onKeyDown={(e) => e.key === "Enter" && handleChangePin(stats.name, stats.eventId)}
                                      placeholder="Nuovo PIN"
                                      className="flex-1 px-2 py-1.5 rounded-lg bg-white/5 border border-white/10 text-white text-xs placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 [color-scheme:dark]"
                                    />
                                    <button
                                      onClick={() => handleChangePin(stats.name, stats.eventId)}
                                      disabled={pinSaving}
                                      className="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white text-[10px] font-semibold hover:bg-blue-500 disabled:opacity-50"
                                    >
                                      Salva
                                    </button>
                                    <button
                                      onClick={() => { setEditingPinKey(null); setPinDraft(""); }}
                                      className="px-2 py-1.5 rounded-lg bg-white/5 text-gray-400 text-[10px] hover:bg-white/10"
                                    >
                                      Annulla
                                    </button>
                                  </div>
                                )}
                                {expandedLinkKey === pinKey && (() => {
                                  const origin = typeof window !== "undefined" ? window.location.origin : "https://rumbaliguria.com";
                                  const customerLink = `${origin}/?ref=${encodeURIComponent(stats.name)}`;
                                  const rrppLink = `${origin}/rrpp/${encodeURIComponent(stats.name)}`;
                                  return (
                                    <div className="space-y-1.5 mt-2 pt-2 border-t border-white/10">
                                      <div>
                                        <p className="text-[9px] text-gray-500 px-1 mb-1">Link per far prenotare la gente:</p>
                                        <div className="p-1.5 rounded-lg bg-white/5 flex items-center gap-2">
                                          <span className="text-[10px] text-gray-400 flex-1 truncate">{customerLink}</span>
                                          <button
                                            onClick={() => { navigator.clipboard.writeText(customerLink).then(() => toast.success("Link copiato!")); }}
                                            className="px-2 py-1 rounded bg-blue-500/20 text-blue-400 text-[10px] font-medium hover:bg-blue-500/30 flex-shrink-0"
                                          >Copia link</button>
                                        </div>
                                      </div>
                                      <div>
                                        <p className="text-[9px] text-gray-500 px-1 mb-1">Link per le statistiche del RR.PP.:</p>
                                        <div className="p-1.5 rounded-lg bg-white/5 flex items-center gap-2">
                                          <span className="text-[10px] text-gray-400 flex-1 truncate">{rrppLink}</span>
                                          <button
                                            onClick={() => { navigator.clipboard.writeText(rrppLink).then(() => toast.success("Link copiato!")); }}
                                            className="px-2 py-1 rounded bg-purple-500/20 text-purple-400 text-[10px] font-medium hover:bg-purple-500/30 flex-shrink-0"
                                          >Copia link</button>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })()}
                              </div>
                              );
                            })}
                          </div>
                        )}
                        {archivedEvents.length > 0 && (
                          <div className="mt-2">
                            <button
                              onClick={() => setShowArchivedLinkStats(v => !v)}
                              className="flex items-center gap-1.5 text-[10px] text-gray-500 hover:text-gray-300 transition-all"
                            >
                              <Archive size={11} />
                              {showArchivedLinkStats ? "Nascondi" : "Vedi"} eventi archiviati ({archivedEvents.length})
                              <span className={`transition-transform ${showArchivedLinkStats ? "rotate-180" : ""}`}>▼</span>
                            </button>
                            {showArchivedLinkStats && (
                              <div className="space-y-1.5 mt-2">
                                {archivedEvents.map(([eventId, group]) => (
                                  <div key={eventId} className="rounded-lg bg-white/5 overflow-hidden">
                                    <button
                                      onClick={() => setOpenArchivedLinkEvent(v => v === eventId ? null : eventId)}
                                      className="w-full flex items-center justify-between p-2 text-left hover:bg-white/5 transition-all"
                                    >
                                      <span className="text-xs font-medium text-gray-300 truncate">{group.eventTitle}</span>
                                      <span className="flex items-center gap-2 flex-shrink-0">
                                        <span className="text-[10px] text-gray-500">{group.entries.length} link</span>
                                        <span className={`text-[10px] text-gray-500 transition-transform ${openArchivedLinkEvent === eventId ? "rotate-180" : ""}`}>▼</span>
                                      </span>
                                    </button>
                                    {openArchivedLinkEvent === eventId && (
                                      <div className="space-y-1.5 max-h-40 overflow-y-auto px-2 pb-2">
                                        {group.entries.map((stats) => {
                                          const pinKey = `${stats.name}::${stats.eventId}`;
                                          return (
                                          <div key={pinKey} className="rounded-lg bg-black/20">
                                            <div className="flex items-center justify-between p-2">
                                              <div className="flex items-center gap-2 min-w-0">
                                                <button
                                                  onClick={() => setExpandedLinkKey(v => v === pinKey ? null : pinKey)}
                                                  title="Vedi i link"
                                                  className="p-1 rounded text-gray-500 hover:text-blue-400 hover:bg-white/5 flex-shrink-0"
                                                >
                                                  <Link2 size={12} />
                                                </button>
                                                <span className="text-xs font-medium text-gray-200 truncate">{stats.name}</span>
                                              </div>
                                              <div className="flex items-center gap-2 flex-shrink-0">
                                                {editingPinKey !== pinKey && (
                                                  <button
                                                    onClick={() => { setEditingPinKey(pinKey); setPinDraft(""); }}
                                                    className="text-[10px] text-gray-500 hover:text-blue-400 font-mono underline decoration-dotted"
                                                    title="Cambia il PIN"
                                                  >
                                                    {stats.pin ? `PIN ${stats.pin}` : "Imposta PIN"}
                                                  </button>
                                                )}
                                                <button
                                                  onClick={() => stats.list.length > 0 && setLinkDrilldown({ name: stats.name, eventTitle: stats.eventTitle, list: stats.list })}
                                                  disabled={stats.list.length === 0}
                                                  title={stats.list.length > 0 ? "Vedi chi ha prenotato con questo link" : undefined}
                                                  className={`flex items-center gap-2 ${stats.list.length === 0 ? "cursor-default" : ""}`}
                                                >
                                                  <span className={`text-[10px] text-blue-400 ${stats.list.length > 0 ? "underline decoration-dotted" : ""}`}>{stats.total} prenot.</span>
                                                  <span className={`text-[10px] text-green-400 ${stats.list.length > 0 ? "underline decoration-dotted" : ""}`}>{stats.used} entrati</span>
                                                </button>
                                                <button
                                                  onClick={() => { setReactivatingLinkKey(v => v === pinKey ? null : pinKey); setReactivateEventId(""); }}
                                                  className="text-[10px] text-purple-400 hover:text-purple-300 font-medium underline decoration-dotted"
                                                  title="Riassegna questo link a un evento attivo"
                                                >
                                                  Riattiva
                                                </button>
                                              </div>
                                            </div>
                                            {editingPinKey === pinKey && (
                                              <div className="flex items-center gap-2 px-2 pb-2">
                                                <input
                                                  type="text"
                                                  inputMode="numeric"
                                                  autoFocus
                                                  value={pinDraft}
                                                  onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, "").slice(0, 6))}
                                                  onKeyDown={(e) => e.key === "Enter" && handleChangePin(stats.name, stats.eventId)}
                                                  placeholder="Nuovo PIN"
                                                  className="flex-1 px-2 py-1.5 rounded-lg bg-white/5 border border-white/10 text-white text-xs placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 [color-scheme:dark]"
                                                />
                                                <button
                                                  onClick={() => handleChangePin(stats.name, stats.eventId)}
                                                  disabled={pinSaving}
                                                  className="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white text-[10px] font-semibold hover:bg-blue-500 disabled:opacity-50"
                                                >
                                                  Salva
                                                </button>
                                                <button
                                                  onClick={() => { setEditingPinKey(null); setPinDraft(""); }}
                                                  className="px-2 py-1.5 rounded-lg bg-white/5 text-gray-400 text-[10px] hover:bg-white/10"
                                                >
                                                  Annulla
                                                </button>
                                              </div>
                                            )}
                                            {reactivatingLinkKey === pinKey && (
                                              <div className="flex items-center gap-2 px-2 pb-2">
                                                <select
                                                  value={reactivateEventId}
                                                  onChange={(e) => setReactivateEventId(e.target.value)}
                                                  className="flex-1 px-2 py-1.5 rounded-lg bg-white/5 border border-white/10 text-white text-[11px] focus:outline-none focus:border-purple-500/40 [color-scheme:dark]"
                                                >
                                                  <option value="">Scegli il nuovo evento</option>
                                                  {events.filter(e => !e.archived).map(ev => (
                                                    <option key={ev.id} value={ev.id}>{ev.title}</option>
                                                  ))}
                                                </select>
                                                <button
                                                  onClick={() => handleReactivateLink(stats.name, stats.pin)}
                                                  disabled={reactivateSaving}
                                                  className="px-2.5 py-1.5 rounded-lg bg-purple-600 text-white text-[10px] font-semibold hover:bg-purple-500 disabled:opacity-50 flex-shrink-0"
                                                >
                                                  Conferma
                                                </button>
                                              </div>
                                            )}
                                            {expandedLinkKey === pinKey && (() => {
                                              const origin = typeof window !== "undefined" ? window.location.origin : "https://rumbaliguria.com";
                                              const customerLink = `${origin}/?ref=${encodeURIComponent(stats.name)}`;
                                              const rrppLink = `${origin}/rrpp/${encodeURIComponent(stats.name)}`;
                                              return (
                                                <div className="space-y-1.5 px-2 pb-2">
                                                  <div>
                                                    <p className="text-[9px] text-gray-500 px-1 mb-1">Link per far prenotare la gente:</p>
                                                    <div className="p-1.5 rounded-lg bg-white/5 flex items-center gap-2">
                                                      <span className="text-[10px] text-gray-400 flex-1 truncate">{customerLink}</span>
                                                      <button
                                                        onClick={() => { navigator.clipboard.writeText(customerLink).then(() => toast.success("Link copiato!")); }}
                                                        className="px-2 py-1 rounded bg-blue-500/20 text-blue-400 text-[10px] font-medium hover:bg-blue-500/30 flex-shrink-0"
                                                      >Copia link</button>
                                                    </div>
                                                  </div>
                                                  <div>
                                                    <p className="text-[9px] text-gray-500 px-1 mb-1">Link per le statistiche del RR.PP.:</p>
                                                    <div className="p-1.5 rounded-lg bg-white/5 flex items-center gap-2">
                                                      <span className="text-[10px] text-gray-400 flex-1 truncate">{rrppLink}</span>
                                                      <button
                                                        onClick={() => { navigator.clipboard.writeText(rrppLink).then(() => toast.success("Link copiato!")); }}
                                                        className="px-2 py-1 rounded bg-purple-500/20 text-purple-400 text-[10px] font-medium hover:bg-purple-500/30 flex-shrink-0"
                                                      >Copia link</button>
                                                    </div>
                                                  </div>
                                                </div>
                                              );
                                            })()}
                                          </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>
            )}

            {/* ─── Accesso Scanner (personale ingresso) ─── */}
            <button
              onClick={() => setShowDoorSection(!showDoorSection)}
              className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white font-medium hover:bg-white/10 transition-all mb-4"
            >
              <span className="flex items-center gap-2 text-sm">
                <DoorOpen size={16} className="text-blue-400" />
                Accesso Scanner (personale ingresso)
              </span>
              <span className={`text-xs text-gray-400 transition-transform ${showDoorSection ? "rotate-180" : ""}`}>▼</span>
            </button>
            {showDoorSection && (
              <div className="p-4 rounded-xl bg-white/5 border border-blue-500/20 mb-4">
                <p className="text-[11px] text-gray-500 mb-3">
                  Per dare a qualcuno (es. un&apos;altra entrata del locale) un accesso che serve SOLO per scansionare i
                  ticket di un evento — niente pannello, niente altri dati. Smette di funzionare da solo appena finisce quella festa.
                </p>
                <div className="flex items-end gap-3 mb-3">
                  <div className="flex-1">
                    <label className="text-xs text-gray-400 mb-1 block">Evento</label>
                    <select
                      value={doorEventId}
                      onChange={(e) => setDoorEventId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40 [color-scheme:dark]"
                    >
                      <option value="">Seleziona evento</option>
                      {events.filter(e => !e.archived).map(ev => (
                        <option key={ev.id} value={ev.id}>{ev.title}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex-1">
                    <label className="text-xs text-gray-400 mb-1 block">Nome accesso</label>
                    <input
                      type="text"
                      value={doorName}
                      onChange={(e) => setDoorName(e.target.value)}
                      placeholder="es. Entrata 2"
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-gray-600 focus:outline-none [color-scheme:dark]"
                    />
                  </div>
                  <div className="w-24 flex-shrink-0">
                    <label className="text-xs text-gray-400 mb-1 block">PIN</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={doorPin}
                      onChange={(e) => setDoorPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="1234"
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-gray-600 focus:outline-none [color-scheme:dark]"
                    />
                  </div>
                  <button
                    onClick={handleSaveDoorPass}
                    disabled={doorSaving}
                    className="px-4 py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm hover:bg-blue-500 transition-all disabled:opacity-50"
                  >
                    {doorSaving ? "..." : "Crea"}
                  </button>
                </div>
                <p className="text-[10px] text-gray-500 mb-3">Se il nome esiste già (es. la settimana prossima), lo riassegna al nuovo evento scelto sopra.</p>

                {doorPasses.length === 0 ? (
                  <p className="text-xs text-gray-500">Nessun accesso creato ancora</p>
                ) : (
                  <div className="space-y-1.5">
                    {doorPasses.map((pass) => {
                      const origin = typeof window !== "undefined" ? window.location.origin : "https://rumbaliguria.com";
                      const link = `${origin}/ingresso/${encodeURIComponent(pass.name)}`;
                      const expired = !!pass.events?.event_date_iso && Date.now() > getEventExpiryUTC(pass.events.event_date_iso);
                      return (
                        <div key={pass.id} className={`p-2 rounded-lg bg-white/5 ${!pass.active || expired ? "opacity-50" : ""}`}>
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2 min-w-0">
                              <button
                                onClick={() => setExpandedDoorId((v) => (v === pass.id ? null : pass.id))}
                                title="Vedi il link"
                                className="p-1 rounded text-gray-500 hover:text-blue-400 hover:bg-white/5 flex-shrink-0"
                              >
                                <Link2 size={12} />
                              </button>
                              <span className="text-xs font-medium text-white truncate">{pass.name}</span>
                              <span className="text-[9px] text-gray-500 truncate">{pass.events?.title}</span>
                              {expired && <span className="text-[9px] text-red-400 flex-shrink-0">Scaduto</span>}
                              {!pass.active && <span className="text-[9px] text-red-400 flex-shrink-0">Disattivo</span>}
                            </div>
                            <div className="flex items-center gap-2 flex-shrink-0">
                              {editingDoorPinId !== pass.id && (
                                <button
                                  onClick={() => { setEditingDoorPinId(pass.id); setDoorPinDraft(""); }}
                                  className="text-[10px] text-gray-500 hover:text-blue-400 font-mono underline decoration-dotted"
                                  title="Cambia il PIN"
                                >
                                  PIN {pass.pin}
                                </button>
                              )}
                              <button
                                onClick={() => handleToggleDoorActive(pass)}
                                title={pass.active ? "Disattiva" : "Riattiva"}
                                className="p-1 rounded text-gray-500 hover:text-yellow-400"
                              >
                                {pass.active ? <Ban size={13} /> : <RotateCcw size={13} />}
                              </button>
                              <button
                                onClick={() => handleDeleteDoorPass(pass)}
                                title="Elimina"
                                className="p-1 rounded text-gray-500 hover:text-red-400"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                          {editingDoorPinId === pass.id && (
                            <div className="flex items-center gap-2 mt-2">
                              <input
                                type="text"
                                inputMode="numeric"
                                autoFocus
                                value={doorPinDraft}
                                onChange={(e) => setDoorPinDraft(e.target.value.replace(/\D/g, "").slice(0, 6))}
                                onKeyDown={(e) => e.key === "Enter" && handleChangeDoorPin(pass)}
                                placeholder="Nuovo PIN"
                                className="flex-1 px-2 py-1.5 rounded-lg bg-white/5 border border-white/10 text-white text-xs placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 [color-scheme:dark]"
                              />
                              <button
                                onClick={() => handleChangeDoorPin(pass)}
                                disabled={doorSaving}
                                className="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white text-[10px] font-semibold hover:bg-blue-500 disabled:opacity-50"
                              >
                                Salva
                              </button>
                              <button
                                onClick={() => { setEditingDoorPinId(null); setDoorPinDraft(""); }}
                                className="px-2 py-1.5 rounded-lg bg-white/5 text-gray-400 text-[10px] hover:bg-white/10"
                              >
                                Annulla
                              </button>
                            </div>
                          )}
                          {expandedDoorId === pass.id && (
                            <div className="mt-2 pt-2 border-t border-white/10">
                              <p className="text-[9px] text-gray-500 px-1 mb-1">Link da dare al personale:</p>
                              <div className="p-1.5 rounded-lg bg-white/5 flex items-center gap-2">
                                <span className="text-[10px] text-gray-400 flex-1 truncate">{link}</span>
                                <button
                                  onClick={() => { navigator.clipboard.writeText(link).then(() => toast.success("Link copiato!")); }}
                                  className="px-2 py-1 rounded bg-blue-500/20 text-blue-400 text-[10px] font-medium hover:bg-blue-500/30 flex items-center gap-1 flex-shrink-0"
                                >
                                  <Copy size={10} /> Copia link
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ─── Codice Gruppo ─── */}
            <button
              onClick={() => setShowGroupSection(!showGroupSection)}
              className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white font-medium hover:bg-white/10 transition-all mb-4"
            >
              <span className="flex items-center gap-2 text-sm">
                <Users size={16} className="text-pink-400" />
                Codice Gruppo (un QR per molte persone)
              </span>
              <span className={`text-xs text-gray-400 transition-transform ${showGroupSection ? "rotate-180" : ""}`}>▼</span>
            </button>
            {showGroupSection && (
              <div className="p-4 rounded-xl bg-white/5 border border-pink-500/20 mb-4">
                <p className="text-[11px] text-gray-500 mb-3">
                  Per un gruppo grande (es. 100-200 persone) a cui un altro locale ti ha dato un solo QR valido per
                  tutti. Ogni scansione conta come un ingresso in più — non si blocca dopo il primo uso, come i
                  biglietti normali. Se metti un tetto, si rifiuta da solo una volta raggiunto.
                </p>
                <div className="flex items-end gap-3 mb-3">
                  <div className="flex-1">
                    <label className="text-xs text-gray-400 mb-1 block">Evento</label>
                    <select
                      value={groupEventId}
                      onChange={(e) => setGroupEventId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-pink-500/40 [color-scheme:dark]"
                    >
                      <option value="">Seleziona evento</option>
                      {events.filter(e => !e.archived).map(ev => (
                        <option key={ev.id} value={ev.id}>{ev.title}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex-1">
                    <label className="text-xs text-gray-400 mb-1 block">Nome (opzionale)</label>
                    <input
                      type="text"
                      value={groupLabel}
                      onChange={(e) => setGroupLabel(e.target.value)}
                      placeholder="es. Gruppo Erasmus"
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-gray-600 focus:outline-none [color-scheme:dark]"
                    />
                  </div>
                  <div className="w-24 flex-shrink-0">
                    <label className="text-xs text-gray-400 mb-1 block">Tetto max.</label>
                    <input
                      type="number"
                      min={1}
                      value={groupMaxInput}
                      onChange={(e) => setGroupMaxInput(e.target.value)}
                      placeholder="es. 150"
                      className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-gray-600 focus:outline-none [color-scheme:dark]"
                    />
                  </div>
                  <button
                    onClick={handleCreateGroupPass}
                    disabled={groupSaving}
                    className="px-4 py-2.5 rounded-xl bg-pink-600 text-white font-semibold text-sm hover:bg-pink-500 transition-all disabled:opacity-50"
                  >
                    {groupSaving ? "..." : "Genera"}
                  </button>
                </div>

                {groupPasses.length === 0 ? (
                  <p className="text-xs text-gray-500">Nessun codice gruppo creato ancora</p>
                ) : (
                  <div className="space-y-1.5">
                    {groupPasses.map((pass) => {
                      const origin = typeof window !== "undefined" ? window.location.origin : "https://rumbaliguria.com";
                      const url = `${origin}/verify/${pass.code}`;
                      const full = pass.max_entries !== null && pass.entries_count >= pass.max_entries;
                      return (
                        <div key={pass.id} className={`p-3 rounded-xl bg-white/5 ${pass.events?.archived ? "opacity-50" : ""}`}>
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap mb-0.5">
                                <span className="text-sm font-medium text-white truncate">{pass.label || "Gruppo"}</span>
                                <span className="text-[9px] text-gray-500 truncate">{pass.events?.title}</span>
                                {full && <span className="text-[9px] text-red-400 flex-shrink-0">Pieno</span>}
                              </div>
                              <span className="text-xs font-bold text-pink-400">
                                {pass.entries_count}{pass.max_entries !== null ? ` / ${pass.max_entries}` : ""} entrate
                              </span>
                            </div>
                            <button
                              onClick={() => handleDeleteGroupPass(pass)}
                              title="Elimina"
                              className="p-1 rounded text-gray-500 hover:text-red-400 flex-shrink-0"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                          <div className="mt-2 flex items-center gap-3">
                            <div className="p-1.5 bg-white rounded-lg flex-shrink-0">
                              <QRCodeSVG value={url} size={70} />
                            </div>
                            <div className="flex-1 min-w-0 space-y-1.5">
                              <p className="text-[9px] text-gray-500">QR da condividere con il gruppo:</p>
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={async () => {
                                    const canvas = await drawPlainQRCanvas(url, pass.label || undefined);
                                    await shareOrDownloadCanvas(canvas, `gruppo-${pass.code}.png`, `QR Gruppo ${pass.label || ""}`);
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-pink-500/20 text-pink-400 text-[11px] font-semibold hover:bg-pink-500/30 flex items-center gap-1.5 flex-shrink-0"
                                >
                                  <Download size={12} /> Scarica QR
                                </button>
                                <button
                                  onClick={() => { navigator.clipboard.writeText(url).then(() => toast.success("Link copiato!")); }}
                                  title="Copia link"
                                  className="p-1.5 rounded-lg bg-white/5 text-gray-400 hover:text-white flex-shrink-0"
                                >
                                  <Copy size={12} />
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Event Form Modal — en portal a document.body: el contenedor
                principal tiene "relative z-10", así que cualquier modal
                anidado adentro queda atrapado debajo del header (sticky
                z-50) sin importar qué z-index le pongamos acá. */}
            {showForm && createPortal(
                <div
                  className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4"
                  onClick={resetForm}
                >
                  <div
                    className="w-full sm:max-w-lg bg-[#0a0a12] border-t sm:border border-blue-500/20 rounded-t-2xl sm:rounded-2xl glow-border max-h-[92vh] overflow-hidden flex flex-col animate-fade-in"
                    onClick={(e) => e.stopPropagation()}
                  >
                  {/* Cabecera fuera del área con scroll: así la X para
                      cerrar siempre queda accesible, nunca tapada por la
                      scrollbar del contenido de abajo. */}
                  <div className="px-5 sm:px-6 pt-5 sm:pt-6 flex-shrink-0">
                    <div className="sm:hidden w-10 h-1 rounded-full bg-white/20 mx-auto mb-4" />

                    <div className="flex items-center justify-between mb-5 sm:mb-6">
                      <h3 className="text-lg sm:text-xl font-bold">
                        {editingEvent ? "✏️ Modifica Evento" : "➕ Nuovo Evento"}
                      </h3>
                      <button onClick={resetForm} className="p-2 rounded-full hover:bg-white/5 text-gray-400">
                        <X size={18} />
                      </button>
                    </div>
                  </div>
                  {/* El scroll va en este div de adentro, no en el de afuera
                      que tiene las esquinas redondeadas — si overflow-y-auto
                      y rounded-2xl están en el mismo elemento, la scrollbar
                      del navegador se sale de las esquinas redondeadas. El
                      padding derecho extra deja aire entre el contenido y la
                      scrollbar, para que no se sienta pegada al borde. */}
                  <div className="overflow-y-auto px-5 sm:px-6 pb-5 sm:pb-6 pr-7 sm:pr-8">

                    <div className="space-y-4">
                      {/* Title */}
                      <div>
                        <label className="text-sm text-gray-400 mb-1 block">📌 Nome Evento *</label>
                        <input
                          type="text"
                          value={formData.title}
                          onChange={(e) => setFormData((p) => ({ ...p, title: e.target.value }))}
                          className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all text-base whitespace-nowrap overflow-x-auto"
                          placeholder="es. WHITE PARTY"
                        />
                      </div>

                        {/* Organizer */}
                        <div>
                          <label className="text-sm text-gray-400 mb-1 block">🎤 Organizzato da</label>
                          <input
                            type="text"
                            value={formData.organizer}
                            onChange={(e) => setFormData((p) => ({ ...p, organizer: e.target.value }))}
                            className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all text-base"
                            placeholder="Rumba Liguria"
                          />
                        </div>

            {/* Event Date ISO (Picker) */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-sm text-gray-400 mb-1 block">📅 Seleziona Data *</label>
                <input
                  type="date"
                  value={formData.event_date_iso}
                  onChange={(e) => {
                    const iso = e.target.value; // "YYYY-MM-DD"
                    let formatted = "";
                    if (iso) {
                      // Parse the date as local (Italy) date — avoid UTC shift by using parts
                      const [y, m, d] = iso.split("-").map(Number);
                      const localDate = new Date(y, m - 1, d); // local midnight, no UTC shift
                      formatted = localDate.toLocaleDateString("it-IT", {
                        weekday: "long",
                        day: "2-digit",
                        month: "long",
                        year: "numeric",
                      }).toUpperCase();
                    }
                    setFormData((p) => ({ ...p, event_date_iso: iso, event_date: formatted }));
                  }}
                  className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:border-blue-500/40 transition-all text-base [color-scheme:dark]"
                />
              </div>
              <div>
                <label className="text-sm text-gray-400 mb-1 block">🏷️ Etichetta Data (opzionale)</label>
                <input
                  type="text"
                  placeholder="es. SABATO 21 MARZO 2026"
                  value={formData.event_date}
                  onChange={(e) => setFormData((p) => ({ ...p, event_date: e.target.value }))}
                  className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder-gray-600 focus:outline-none focus:border-blue-500/40 transition-all text-base"
                />
              </div>
            </div>
            <p className="text-[10px] text-gray-500 -mt-2">La &quot;Seleziona Data&quot; serve per l&apos;archiviazione automatica. L&apos; &quot;Etichetta&quot; è come apparirà sul sito.</p>

                          {/* Time start + Time end */}
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="text-sm text-gray-400 mb-1 block">🕐 Ora Inizio</label>
                              <input
                                type="time"
                                value={formData.event_time}
                                onChange={(e) => setFormData((p) => ({ ...p, event_time: e.target.value }))}
                                className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:border-blue-500/40 transition-all text-base [color-scheme:dark]"
                              />
                            </div>
                            <div>
                              <label className="text-sm text-gray-400 mb-1 block">🕐 Ora Fine</label>
                              <input
                                type="time"
                                value={formData.event_time_end}
                                onChange={(e) => setFormData((p) => ({ ...p, event_time_end: e.target.value }))}
                                className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:border-blue-500/40 transition-all text-base [color-scheme:dark]"
                              />
                            </div>
                          </div>
                          <p className="text-[10px] text-gray-600 -mt-2">L&apos;evento si archivia automaticamente il giorno dopo la data inserita</p>

                          {/* Scheduled publish */}
                          <div>
                            <label className="text-sm text-gray-400 mb-1 block">⏰ Pubblica automaticamente il</label>
                            <input
                              type="datetime-local"
                              value={formData.publish_at}
                              onChange={(e) => setFormData((p) => ({ ...p, publish_at: e.target.value }))}
                              className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:border-blue-500/40 transition-all text-base [color-scheme:dark]"
                            />
                            <p className="text-[10px] text-gray-600 mt-1">Lascia vuoto per pubblicare subito. Se imposti una data, l&apos;evento sarà nascosto fino a quella data/ora.</p>
                          </div>

                          {/* Inizio / Fine vendita ticket */}
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="text-sm text-gray-400 mb-1 block">🟢 Inizio Vendita</label>
                              <input
                                type="datetime-local"
                                value={formData.sale_start}
                                onChange={(e) => setFormData((p) => ({ ...p, sale_start: e.target.value }))}
                                className="w-full px-3 py-3 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:border-green-500/40 transition-all text-sm [color-scheme:dark]"
                              />
                            </div>
                            <div>
                              <label className="text-sm text-gray-400 mb-1 block">🔴 Fine Vendita</label>
                              <input
                                type="datetime-local"
                                value={formData.sale_end}
                                onChange={(e) => setFormData((p) => ({ ...p, sale_end: e.target.value }))}
                                className="w-full px-3 py-3 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:border-red-500/40 transition-all text-sm [color-scheme:dark]"
                              />
                            </div>
                          </div>
                          {(formData.sale_start || formData.sale_end) && (
                            <p className="text-[10px] text-gray-500 -mt-1">
                              {formData.sale_start && !formData.sale_end && "Le prenotazioni aprono dal " + new Date(formData.sale_start).toLocaleString("it-IT")}
                              {!formData.sale_start && formData.sale_end && "Le prenotazioni chiudono il " + new Date(formData.sale_end).toLocaleString("it-IT")}
                              {formData.sale_start && formData.sale_end && `Vendita: ${new Date(formData.sale_start).toLocaleString("it-IT")} → ${new Date(formData.sale_end).toLocaleString("it-IT")}`}
                            </p>
                          )}

                          {/* Archive at */}
                          <div>
                            <label className="text-sm text-gray-400 mb-1 block">📦 Archivia automaticamente il</label>
                            <input
                              type="datetime-local"
                              value={formData.archive_at}
                              onChange={(e) => setFormData((p) => ({ ...p, archive_at: e.target.value }))}
                              className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:border-orange-500/40 transition-all text-base [color-scheme:dark]"
                            />
                            <p className="text-[10px] text-gray-600 mt-1">
                              {formData.archive_at
                                ? `L'evento si archivierà automaticamente il ${new Date(formData.archive_at).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" })}`
                                : "Lascia vuoto per usare la logica automatica (05:00 del giorno dopo l'evento)."}
                            </p>
                          </div>

                            {/* Max tickets + Max per person + Min age */}
                            <div className="grid grid-cols-3 gap-2">
                              <div>
                                <label className="text-sm text-gray-400 mb-1 block">🎟️ Max Totale</label>
                                <input
                                  type="number"
                                  min="1"
                                  value={formData.max_tickets}
                                  onChange={(e) => setFormData((p) => ({ ...p, max_tickets: e.target.value }))}
                                  className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all text-base"
                                  placeholder="es. 400"
                                />
                              </div>
                              <div>
                                <label className="text-sm text-gray-400 mb-1 block">👤 Max p/persona</label>
                                <input
                                  type="number"
                                  min="1"
                                  value={formData.max_per_person}
                                  onChange={(e) => setFormData((p) => ({ ...p, max_per_person: e.target.value }))}
                                  className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all text-base"
                                  placeholder="es. 5"
                                />
                              </div>
                              <div>
                                <label className="text-sm text-gray-400 mb-1 block">🔞 Età Min.</label>
                                <input
                                  type="number"
                                  min="0"
                                  max="99"
                                  value={formData.min_age}
                                  onChange={(e) => setFormData((p) => ({ ...p, min_age: e.target.value }))}
                                  className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all text-base"
                                  placeholder="es. 18"
                                />
                              </div>
                            </div>
                            {(formData.max_tickets || formData.max_per_person) && (
                              <p className="text-[10px] text-gray-500 -mt-2">
                                {formData.max_tickets && `Max ${formData.max_tickets} tickets totali`}
                                {formData.max_tickets && formData.max_per_person && " · "}
                                {formData.max_per_person && `Max ${formData.max_per_person} per persona`}
                              </p>
                            )}

                          {/* Dress Code */}
                          <div>
                            <label className="text-sm text-gray-400 mb-1 block">👗 Dress Code (opzionale)</label>
                            <input
                              type="text"
                              value={formData.dress_code}
                              onChange={(e) => setFormData((p) => ({ ...p, dress_code: e.target.value }))}
                              className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all text-base"
                              placeholder="es. Vestito bianco, Casual elegante..."
                            />
                          </div>

                      {/* Details */}
                      <div>
                          <label className="text-base text-gray-300 mb-2 block font-medium">📝 Dettagli / Descrizione</label>
                          <textarea
                            value={formData.details}
                            onChange={(e) => setFormData((p) => ({ ...p, details: e.target.value }))}
                            rows={8}
                            className="w-full px-4 py-4 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all resize-y text-lg leading-relaxed"
                            placeholder="Descrizione dell'evento, orari, luogo..."
                            style={{ minHeight: '180px' }}
                          />
                      </div>

                        {/* ─── Biglietti ─── */}
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-sm text-gray-400 block">🎟️ Biglietti (max 5)</label>
                            {formTicketTypes.length < 5 && (
                              <button
                                onClick={openAddTicketType}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600/20 text-blue-400 border border-blue-500/30 hover:bg-blue-600/30 transition-all text-xs font-medium"
                              >
                                <Plus size={13} /> Aggiungi biglietti
                              </button>
                            )}
                          </div>
                          <p className="text-[10px] text-gray-500 mb-2">Il prezzo (e se l&apos;evento si paga online) si decide qui — per un prezzo semplice, aggiungi un solo biglietto a pagamento. Senza biglietti, l&apos;evento resta gratuito.</p>
                          {formTicketTypes.length === 0 ? (
                            <p className="text-xs text-gray-600 py-3 text-center border border-dashed border-white/10 rounded-lg">Nessun biglietto aggiunto</p>
                          ) : (
                            <div className="space-y-2">
                              {formTicketTypes.map((tt, i) => (
                                <button
                                  key={i}
                                  onClick={() => openEditTicketType(i)}
                                  className="w-full flex items-center gap-2.5 p-2.5 rounded-lg bg-white/5 border border-white/10 hover:border-white/20 transition-all text-left"
                                >
                                  <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ background: tt.color }} />
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm text-white truncate">{tt.name || "(senza nome)"}</p>
                                    <p className="text-[10px] text-gray-500">
                                      {tt.quantity != null ? `Cupo: ${tt.quantity}` : "Senza cupo"}
                                    </p>
                                  </div>
                                  <span className={`text-xs font-bold flex-shrink-0 ${tt.price ? "text-blue-400" : "text-green-400"}`}>
                                    {tt.price ? formatEUR(Math.round(tt.price * 100)) : "Gratis"}
                                  </span>
                                  <span
                                    onClick={(e) => { e.stopPropagation(); setFormTicketTypes(prev => prev.filter((_, j) => j !== i)); }}
                                    className="p-1.5 rounded-lg bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-all flex-shrink-0"
                                  >
                                    <X size={13} />
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                          {formTicketTypes.some((tt) => tt.price && tt.price > 0) && (
                            <div className="mt-2 rounded-xl border border-white/10 overflow-hidden">
                              <div
                                onClick={() => setFormData((p) => ({ ...p, promo_enabled: !p.promo_enabled }))}
                                className={`flex items-center gap-3 p-3 cursor-pointer transition-all ${
                                  formData.promo_enabled ? "bg-pink-500/10" : "bg-white/5 hover:bg-white/10"
                                }`}
                              >
                                <div className={`w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 border-2 transition-all ${
                                  formData.promo_enabled ? "bg-pink-500 border-pink-500" : "border-gray-600"
                                }`}>
                                  {formData.promo_enabled && <span className="text-white text-[10px]">✓</span>}
                                </div>
                                <p className="text-sm text-white font-medium">🎁 Promozione</p>
                              </div>
                              {formData.promo_enabled && (
                                <div className="p-3 border-t border-white/10 bg-pink-500/5 flex items-center gap-2 flex-wrap">
                                  <span className="text-xs text-gray-400">Ogni</span>
                                  <input
                                    type="number"
                                    min="2"
                                    value={formData.promo_group}
                                    onChange={(e) => setFormData((p) => ({ ...p, promo_group: e.target.value }))}
                                    className="w-16 px-2 py-1.5 rounded-lg bg-white/5 border border-white/10 text-white text-sm text-center focus:outline-none focus:border-pink-500/40"
                                  />
                                  <span className="text-xs text-gray-400">biglietti,</span>
                                  <input
                                    type="number"
                                    min="1"
                                    value={formData.promo_free}
                                    onChange={(e) => setFormData((p) => ({ ...p, promo_free: e.target.value }))}
                                    className="w-16 px-2 py-1.5 rounded-lg bg-white/5 border border-white/10 text-white text-sm text-center focus:outline-none focus:border-pink-500/40"
                                  />
                                  <span className="text-xs text-gray-400">gratis</span>
                                  {(() => {
                                    const g = parseInt(formData.promo_group) || 0;
                                    const f = parseInt(formData.promo_free) || 0;
                                    if (g < 2 || f < 1 || f >= g) {
                                      return <p className="w-full text-[10px] text-red-400 mt-1">I numeri non sono validi (es. 3 e 1) — la promo non si applicherà.</p>;
                                    }
                                    return <p className="w-full text-[10px] text-gray-500 mt-1">Es.: {g} → paga {g - f}, {g * 2} → paga {(g - f) * 2}.</p>;
                                  })()}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Maps URL — Place Autocomplete */}
                        <div className="relative">
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-sm text-gray-400">📍 Luogo / Posizione (opzionale)</label>
                            <button
                              type="button"
                              onClick={() => {
                                setManualLinkMode(!manualLinkMode);
                                setPlaceQuery("");
                                setFormData(p => ({ ...p, maps_url: "" }));
                                setPlaceSuggestions([]);
                              }}
                              className="text-[10px] text-blue-400 hover:text-blue-300 transition-colors"
                            >
                              {manualLinkMode ? "🔍 Cerca per nome" : "🔗 Incolla link"}
                            </button>
                          </div>
                          {manualLinkMode ? (
                            <input
                              type="url"
                              value={formData.maps_url}
                              onChange={(e) => setFormData(p => ({ ...p, maps_url: e.target.value }))}
                              className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all text-base"
                              placeholder="https://maps.google.com/..."
                              autoComplete="off"
                            />
                          ) : (
                            <div className="relative">
                              <input
                                type="text"
                                value={placeQuery}
                                onChange={(e) => handlePlaceSearch(e.target.value)}
                                className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all text-base pr-10"
                                placeholder="es. Byblos Club, Riccione..."
                                autoComplete="off"
                              />
                              {placeLoading && (
                                <div className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                              )}
                              {placeQuery && !placeLoading && (
                                <button
                                  type="button"
                                  onClick={() => { setPlaceQuery(""); setFormData(p => ({ ...p, maps_url: "" })); setPlaceSuggestions([]); }}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white transition-colors"
                                >
                                  <X size={14} />
                                </button>
                              )}
                            </div>
                          )}
                          {placeSuggestions.length > 0 && !manualLinkMode && (
                            <div className="absolute z-50 w-full mt-1 bg-[#0f0f1a] border border-blue-500/20 rounded-xl overflow-hidden shadow-xl">
                              {placeSuggestions.map((place, i) => (
                                <button
                                  key={i}
                                  type="button"
                                  onClick={() => handlePlaceSelect(place)}
                                  className="w-full text-left px-4 py-3 text-sm text-gray-300 hover:bg-blue-500/10 hover:text-white transition-all border-b border-white/5 last:border-0 flex items-start gap-2"
                                >
                                  <MapPin size={14} className="text-blue-400 flex-shrink-0 mt-0.5" />
                                  <span className="line-clamp-2">{place.display_name}</span>
                                </button>
                              ))}
                            </div>
                          )}
                          {formData.maps_url && formData.maps_url.startsWith("http") && (
                            <p className="text-[10px] text-green-400 mt-1 flex items-center gap-1">
                              <CheckCircle size={10} /> Posizione selezionata
                            </p>
                          )}
                        </div>

                        {/* Nome del locale mostrato al pubblico — separato dal link mappa */}
                        <div>
                          <label className="text-sm text-gray-400 mb-1 block">🏠 Nome del locale (opzionale)</label>
                          <input
                            type="text"
                            value={formData.venue_name}
                            onChange={(e) => setFormData((p) => ({ ...p, venue_name: e.target.value }))}
                            className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all text-base"
                            placeholder="es. Casa Mia Club, Genova Centro"
                          />
                          <p className="text-[10px] text-gray-500 mt-1">Se vuoto, viene mostrato &quot;Rumba Liguria&quot;.</p>
                        </div>

                      {/* Popular toggle */}
                      <div
                        onClick={() => setFormData((p) => ({ ...p, is_popular: !p.is_popular }))}
                        className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer border transition-all ${
                          formData.is_popular
                            ? "bg-yellow-500/10 border-yellow-500/30"
                            : "bg-white/5 border-white/10 hover:border-white/20"
                        }`}
                      >
                        <div className={`w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 border-2 transition-all ${
                          formData.is_popular ? "bg-yellow-500 border-yellow-500" : "border-gray-600"
                        }`}>
                          {formData.is_popular && <span className="text-white text-[10px]">✓</span>}
                        </div>
                        <div>
                          <p className="text-sm text-white font-medium flex items-center gap-1.5">
                            <Star size={14} className="text-yellow-400" />
                            Segna come Popolare
                          </p>
                          <p className="text-[10px] text-gray-500">Mostra un badge &quot;Popolare&quot; sull&apos;evento</p>
                        </div>
                      </div>

                      {/* Private event toggle */}
                      <div
                        onClick={() => setFormData((p) => ({ ...p, unlisted: !p.unlisted }))}
                        className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer border transition-all ${
                          formData.unlisted
                            ? "bg-purple-500/10 border-purple-500/30"
                            : "bg-white/5 border-white/10 hover:border-white/20"
                        }`}
                      >
                        <div className={`w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 border-2 transition-all ${
                          formData.unlisted ? "bg-purple-500 border-purple-500" : "border-gray-600"
                        }`}>
                          {formData.unlisted && <span className="text-white text-[10px]">✓</span>}
                        </div>
                        <div>
                          <p className="text-sm text-white font-medium flex items-center gap-1.5">
                            <EyeOff size={14} className="text-purple-400" />
                            Evento privato
                          </p>
                          <p className="text-[10px] text-gray-500">Non appare sul sito — visibile solo con il link privato</p>
                        </div>
                      </div>

                      {/* Flyer Ratio */}
                      <div>
                        <label className="text-sm text-gray-400 mb-1 block">🖼️ Formato Flyer</label>
                        <div className="flex gap-2">
                          {["16:9", "9:16", "1:1"].map((ratio) => (
                            <button
                              key={ratio}
                              onClick={() => setFormData((p) => ({ ...p, flyer_ratio: ratio }))}
                              className={`flex-1 px-3 py-2.5 sm:py-2 rounded-lg text-xs sm:text-sm transition-all text-center ${
                                formData.flyer_ratio === ratio
                                  ? "bg-blue-500/20 text-blue-400 border border-blue-500/30"
                                  : "bg-white/5 text-gray-400 hover:bg-white/10"
                              }`}
                            >
                              {ratio}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Flyer Upload */}
                      <div>
                        <label className="text-sm text-gray-400 mb-1 block">📸 Flyer / Copertina</label>
                        {formData.flyer_url ? (
                          <div className="relative rounded-xl overflow-hidden bg-black mb-2">
                            {(() => {
                              const [rw, rh] = formData.flyer_ratio === "9:16" ? [900, 1600] : formData.flyer_ratio === "1:1" ? [1000, 1000] : [1600, 900];
                              return <Image src={formData.flyer_url} alt="Preview" width={rw} height={rh} sizes="(max-width:640px) 100vw, 640px" className="w-full h-auto block" />;
                            })()}
                            <button
                              onClick={() => setFormData((p) => ({ ...p, flyer_url: "" }))}
                              className="absolute top-2 right-2 p-1.5 rounded-full bg-black/70 text-white hover:bg-red-500/80 transition-all"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ) : (
                          <label className="flex flex-col items-center justify-center w-full h-28 sm:h-32 rounded-xl border-2 border-dashed border-white/10 hover:border-blue-500/30 transition-all cursor-pointer active:border-blue-500/40">
                            <Upload size={24} className="text-gray-500 mb-2" />
                            <span className="text-sm text-gray-500">
                              {uploading ? "Caricamento..." : "Tocca per caricare il flyer"}
                            </span>
                            <span className="text-[10px] text-gray-600 mt-1">Qualsiasi formato — si carica senza modifiche</span>
                            <input
                              type="file"
                              accept="image/*,image/png,image/jpeg,image/webp,image/heic,image/heif"
                              onChange={handleUpload}
                              className="hidden"
                              disabled={uploading}
                            />
                          </label>
                        )}
                      </div>

                        {/* Notify users toggle (only for new events) */}
                        {!editingEvent && users.length > 0 && (
                          <div
                            onClick={() => setNotifyOnPublish(!notifyOnPublish)}
                            className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer border transition-all ${
                              notifyOnPublish
                                ? "bg-blue-500/10 border-blue-500/30"
                                : "bg-white/5 border-white/10 hover:border-white/20"
                            }`}
                          >
                            <div className={`w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 border-2 transition-all ${
                              notifyOnPublish ? "bg-blue-500 border-blue-500" : "border-gray-600"
                            }`}>
                              {notifyOnPublish && <span className="text-white text-[10px]">✓</span>}
                            </div>
                            <div>
                              <p className="text-sm text-white font-medium flex items-center gap-1.5">
                                <Mail size={14} className="text-blue-400" />
                                📧 Avvisa tutti via Email
                              </p>
                              <p className="text-[10px] text-gray-500">Manda l&apos;evento a {users.length} utenti registrati</p>
                            </div>
                          </div>
                        )}

                      {/* Submit */}
                        {formData.publish_at && new Date(formData.publish_at) > new Date() && (
                          <div className="flex items-center gap-2 p-3 rounded-xl bg-orange-500/10 border border-orange-500/30">
                            <span className="text-lg">⏰</span>
                            <div>
                              <p className="text-sm text-orange-300 font-medium">Pubblicazione programmata</p>
                              <p className="text-[11px] text-orange-400/70">
                                Si pubblicherà automaticamente il{" "}
                                {new Date(formData.publish_at).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" })}
                              </p>
                              <p className="text-[10px] text-gray-500 mt-0.5">Il cron job controlla ogni minuto — garantito ✓</p>
                            </div>
                          </div>
                        )}
                        <button
                          onClick={handleSave}
                          disabled={saving}
                          className={`w-full py-3.5 sm:py-3 rounded-xl text-white font-semibold transition-all duration-300 disabled:opacity-50 flex items-center justify-center gap-2 text-base active:scale-[0.98] ${
                            formData.publish_at && new Date(formData.publish_at) > new Date()
                              ? "bg-gradient-to-r from-orange-600 to-orange-500 hover:from-orange-500 hover:to-orange-400"
                              : "bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-500 hover:to-blue-400 glow-blue-sm"
                          }`}
                        >
                          {saving ? (
                            <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> Salvataggio...</>
                          ) : formData.publish_at && new Date(formData.publish_at) > new Date() ? (
                            <><span>⏰</span> Programma per {new Date(formData.publish_at).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" })}</>
                          ) : editingEvent ? (
                            <><Save size={18} /> Aggiorna Evento</>
                          ) : (
                            <><Save size={18} /> Pubblica Evento</>
                          )}
                        </button>
                  </div>
                  </div>
                </div>
              </div>,
              document.body
            )}

            {/* ─── Modale Aggiungi/Modifica biglietto ───
                También en portal, por la misma razón: atrapado dentro del
                z-10 principal, quedaría tapado por el header. */}
            {showTicketTypeForm && createPortal(
              <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4" onClick={e => { if (e.target === e.currentTarget) setShowTicketTypeForm(false); }}>
                <div className="w-full sm:max-w-md bg-[#0d0d1a] sm:rounded-2xl rounded-t-2xl border border-white/10 overflow-hidden max-h-[90vh] flex flex-col">
                  <div className="flex items-center justify-between p-4 border-b border-white/10 flex-shrink-0">
                    <h3 className="font-bold text-white text-base">
                      {ticketTypeStep === "choose" ? "Nuovo biglietto" : ticketDraft.price !== undefined || ticketDraftNetPrice ? "Biglietto a pagamento" : "Biglietto gratuito"}
                    </h3>
                    <button onClick={() => setShowTicketTypeForm(false)} className="p-2 rounded-lg bg-white/5 text-gray-400 hover:text-white transition-all"><X size={15} /></button>
                  </div>

                  {ticketTypeStep === "choose" ? (
                    <div className="p-4 grid grid-cols-2 gap-3">
                      <button
                        onClick={() => { setTicketDraft({ ...DEFAULT_TICKET_DRAFT }); setTicketDraftNetPrice(""); setTicketTypeStep("edit"); }}
                        className="py-8 rounded-xl bg-green-500/10 border border-green-500/25 text-green-400 font-semibold hover:bg-green-500/20 transition-all"
                      >
                        Gratuito
                      </button>
                      <button
                        onClick={() => { setTicketDraft({ ...DEFAULT_TICKET_DRAFT, price: 0 }); setTicketDraftNetPrice(""); setTicketTypeStep("edit"); }}
                        className="py-8 rounded-xl bg-blue-500/10 border border-blue-500/25 text-blue-400 font-semibold hover:bg-blue-500/20 transition-all"
                      >
                        Pagato
                      </button>
                    </div>
                  ) : (
                    <div className="p-4 space-y-3 overflow-y-auto flex-1">
                      <div>
                        <label className="text-xs text-gray-400 mb-1 block">Nome del biglietto *</label>
                        <input
                          value={ticketDraft.name}
                          maxLength={50}
                          onChange={(e) => setTicketDraft((p) => ({ ...p, name: e.target.value }))}
                          placeholder="Inserisci un nome breve e riconoscibile"
                          className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40"
                        />
                      </div>
                      <div>
                        <label className="text-xs text-gray-400 mb-1 block">Descrizione</label>
                        <textarea
                          value={ticketDraft.description || ""}
                          onChange={(e) => setTicketDraft((p) => ({ ...p, description: e.target.value }))}
                          placeholder="Informazioni facoltative"
                          rows={2}
                          className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40 resize-none"
                        />
                      </div>
                      <div>
                        <label className="text-xs text-gray-400 mb-1 block">Termini e condizioni (opzionale)</label>
                        <textarea
                          value={ticketDraft.terms || ""}
                          onChange={(e) => setTicketDraft((p) => ({ ...p, terms: e.target.value }))}
                          placeholder="es. In caso di smarrimento del biglietto non è previsto rimborso."
                          rows={2}
                          maxLength={1000}
                          className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40 resize-none"
                        />
                        <p className="text-[10px] text-gray-600 mt-1">Il cliente dovrà accettarli nel carrello prima di pagare.</p>
                      </div>
                      <div>
                        <label className="text-xs text-gray-400 mb-1 block">Quantità (vuoto = senza limite)</label>
                        <input
                          type="number"
                          min="0"
                          value={ticketDraft.quantity ?? ""}
                          onChange={(e) => {
                            const v = e.target.value === "" ? null : parseInt(e.target.value);
                            setTicketDraft((p) => ({ ...p, quantity: Number.isFinite(v) && (v as number) > 0 ? v : null }));
                          }}
                          placeholder="es. 50"
                          className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-xs text-gray-400 mb-1 block">Inizio vendita</label>
                          <input
                            type="datetime-local"
                            value={ticketDraft.sale_start ? (() => { const d = new Date(ticketDraft.sale_start as string); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); })() : ""}
                            onChange={(e) => setTicketDraft((p) => ({ ...p, sale_start: e.target.value ? new Date(e.target.value).toISOString() : null }))}
                            className="w-full px-2.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none focus:border-blue-500/40 [color-scheme:dark]"
                          />
                          <p className="text-[10px] text-gray-500 mt-1">Vuoto = subito</p>
                        </div>
                        <div>
                          <label className="text-xs text-gray-400 mb-1 block">Fine vendita</label>
                          <input
                            type="datetime-local"
                            value={ticketDraft.sale_end ? (() => { const d = new Date(ticketDraft.sale_end as string); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); })() : ""}
                            onChange={(e) => setTicketDraft((p) => ({ ...p, sale_end: e.target.value ? new Date(e.target.value).toISOString() : null }))}
                            className="w-full px-2.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none focus:border-blue-500/40 [color-scheme:dark]"
                          />
                          <p className="text-[10px] text-gray-500 mt-1">Vuoto = mai</p>
                        </div>
                      </div>
                      <div>
                        <div className="flex items-center gap-3">
                          <label className="text-xs text-gray-400">Colore</label>
                          <input
                            type="color"
                            value={ticketDraft.color}
                            onChange={(e) => setTicketDraft((p) => ({ ...p, color: e.target.value }))}
                            className="w-9 h-9 rounded-lg bg-white/5 border border-white/10 cursor-pointer [color-scheme:dark]"
                          />
                        </div>
                        <p className="text-[10px] text-gray-500 mt-1">Questo colore sarà anche il colore del QR del biglietto.</p>
                        {!isQrSafeColor(ticketDraft.color) && (
                          <p className="text-[10px] text-yellow-500 mt-1">⚠️ Troppo chiaro: il QR userà il nero per restare leggibile allo scanner.</p>
                        )}
                      </div>

                      {(ticketDraft.price !== undefined) && (
                        <div className="p-3 rounded-xl bg-blue-500/5 border border-blue-500/20 space-y-2.5">
                          <div>
                            <label className="text-xs text-gray-400 mb-1 block">Prezzo (quello che vuoi ricevere tu, €)</label>
                            <input
                              value={ticketDraftNetPrice}
                              inputMode="decimal"
                              onChange={(e) => setTicketDraftNetPrice(e.target.value)}
                              placeholder="es. 10"
                              className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40"
                            />
                          </div>
                          <div
                            onClick={() => setTicketDraft((p) => ({ ...p, feesToBuyer: !p.feesToBuyer }))}
                            className="flex items-center gap-2.5 p-2.5 rounded-lg cursor-pointer bg-white/5 border border-white/10"
                          >
                            <div className={`w-9 h-5 rounded-full transition-all flex-shrink-0 ${ticketDraft.feesToBuyer ? "bg-blue-500" : "bg-white/10"}`}>
                              <div className={`w-4 h-4 bg-white rounded-full transition-all mt-0.5 ${ticketDraft.feesToBuyer ? "translate-x-4" : "translate-x-0.5"}`} />
                            </div>
                            <span className="text-xs text-gray-300">Il cliente paga anche la commissione Stripe</span>
                          </div>
                          {(() => {
                            const net = parseFloat(ticketDraftNetPrice.replace(",", "."));
                            if (!Number.isFinite(net) || net <= 0) return null;
                            const totalCents = ticketDraft.feesToBuyer ? grossUpForStripeFee(Math.round(net * 100)) : Math.round(net * 100);
                            return (
                              <p className="text-xs text-gray-400">
                                {ticketDraft.feesToBuyer ? "Totale che pagherà su Stripe" : "Prezzo"}: <span className="font-bold text-white">{formatEUR(totalCents)}</span>
                                {ticketDraft.feesToBuyer && <span className="text-gray-600"> (sul sito vede solo €{net.toFixed(2)} — la commissione si aggiunge come riga a parte solo su Stripe)</span>}
                              </p>
                            );
                          })()}
                        </div>
                      )}

                      <div className="flex gap-2 pt-1">
                        <button onClick={saveTicketTypeDraft} className="flex-1 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-500 transition-all active:scale-95">
                          {editingTicketIndex === null ? "Aggiungi" : "Salva"}
                        </button>
                        <button onClick={() => setShowTicketTypeForm(false)} className="flex-1 py-2.5 rounded-xl bg-white/5 text-gray-300 text-sm font-medium hover:bg-white/10 transition-all active:scale-95">Annulla</button>
                      </div>
                    </div>
                  )}
                </div>
              </div>,
              document.body
            )}

            {/* Events List */}
            <div className="space-y-2 sm:space-y-3">
              {events.length === 0 ? (
                <div className="text-center py-12 text-gray-500">
                  <Calendar size={40} className="mx-auto mb-3 text-gray-600" />
                  <p>Nessun evento creato</p>
                </div>
                  ) : (
                      events.filter(e => !e.archived).map((event) => (
                        <div
                          key={event.id}
                          draggable
                          onDragStart={() => handleDragStart(event.id)}
                          onDragOver={(e) => handleDragOver(e, event.id)}
                          onDrop={() => handleDrop(event.id)}
                          onDragLeave={() => setDragOverId(null)}
                          className={`p-3 sm:p-4 rounded-xl bg-[#0a0a12] border transition-all flex items-start gap-3 sm:gap-4 flex-wrap animate-fade-in cursor-grab active:cursor-grabbing ${
                            dragOverId === event.id
                              ? "border-blue-500/60 bg-blue-500/5"
                              : "border-blue-500/10 hover:border-blue-500/20"
                          }`}
                        >
                      <div className="text-gray-600 flex-shrink-0 touch-none select-none mt-1">
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor"><circle cx="4" cy="3" r="1.2"/><circle cx="10" cy="3" r="1.2"/><circle cx="4" cy="7" r="1.2"/><circle cx="10" cy="7" r="1.2"/><circle cx="4" cy="11" r="1.2"/><circle cx="10" cy="11" r="1.2"/></svg>
                      </div>
                      {event.flyer_url && (
                        <Image
                          src={event.flyer_url}
                          alt={event.title}
                          width={64}
                          height={64}
                          className="w-12 h-12 sm:w-16 sm:h-16 rounded-lg object-cover flex-shrink-0"
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-semibold text-white truncate text-sm sm:text-base">
                            {event.title}
                          </h4>
                          {event.is_popular && (
                            <span className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-yellow-500/15 text-yellow-400 text-[10px] font-medium border border-yellow-500/20 flex-shrink-0">
                              <Star size={9} /> Popolare
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 sm:gap-3 text-[10px] sm:text-xs text-gray-500 mt-1 flex-wrap">
                          <span className={event.price === "free" ? "text-green-400" : "text-blue-400"}>
                            {event.price === "free" ? "Gratis" : event.price}
                          </span>
                            <span>{event.organizer || "Rumba Liguria"}</span>
                            <span>{new Date(event.created_at).toLocaleDateString("it-IT")}</span>
                            {event.event_date && (
                              <span className="text-orange-400 flex items-center gap-0.5">
                                <Calendar size={9} />
                                {event.event_date}
                              </span>
                            )}
                          {event.reservation_total !== undefined && (
                            <span className="text-purple-400 flex items-center gap-0.5"><Ticket size={9} />{event.reservation_total} prenot.</span>
                          )}
                          {event.maps_url && (
                            <span className="text-blue-400 flex items-center gap-0.5"><MapPin size={9} />Mappa</span>
                          )}
                          {event.unlisted && (
                            <span className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-purple-500/15 text-purple-400 text-[10px] font-medium border border-purple-500/20 flex-shrink-0">
                              <EyeOff size={9} /> Privato
                            </span>
                          )}
                        </div>
                      </div>
                        <div className="flex flex-wrap gap-1.5 sm:gap-2 flex-shrink-0 justify-end ml-auto">
                          {event.unlisted && (
                            <button
                              onClick={() => {
                                const origin = typeof window !== "undefined" ? window.location.origin : "https://rumbaliguria.com";
                                navigator.clipboard.writeText(`${origin}/?evento=${event.id}`);
                                toast.success("Link privato copiato!");
                              }}
                              title="Copia link privato"
                              className="p-2 rounded-lg bg-white/5 text-gray-400 hover:text-purple-400 hover:bg-purple-500/10 transition-all active:bg-purple-500/20"
                            >
                              <EyeOff size={15} />
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setStatsEvent(event);
                              setStatsTessereCount(null);
                              setStatsExtraCount(null);
                              setTessereEntriesOpen(false);
                              setTessereEntries(null);
                              setStatsPrizesCount(null);
                              setPrizesEntriesOpen(false);
                              setStatsPrizesList(null);
                              setCardActivity(null);
                              setCardActivityOpen(null);
                              fetch(`/api/events/${event.id}/live-counts`).then((r) => r.json()).then((d) => { setStatsTessereCount(d.tessere ?? 0); setStatsExtraCount(d.extra ?? 0); }).catch(() => {});
                              fetch(`/api/admin/prizes?event_id=${event.id}`).then((r) => r.json()).then((d) => { if (Array.isArray(d)) setStatsPrizesCount(d.length); }).catch(() => {});
                              fetch(`/api/events/${event.id}/card-activity`).then((r) => r.json()).then((d) => setCardActivity(d)).catch(() => {});
                            }}
                            title="Statistiche evento"
                            className="p-2 rounded-lg bg-white/5 text-gray-400 hover:text-purple-400 hover:bg-purple-500/10 transition-all active:bg-purple-500/20"
                          >
                            <BarChart2 size={15} />
                          </button>
                          <button
                            onClick={() => handleNotifyEvent(event.id, event.title)}
                            disabled={notifying === event.id}
                            title="Invia email a tutti gli utenti"
                            className="p-2 rounded-lg bg-white/5 text-gray-400 hover:text-blue-400 hover:bg-blue-500/10 transition-all active:bg-blue-500/20 disabled:opacity-40"
                          >
                            {notifying === event.id
                              ? <div className="w-3.5 h-3.5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                              : <Bell size={15} />}
                          </button>
                          <button
                            onClick={() => handleEdit(event)}
                            className="p-2 rounded-lg bg-white/5 text-gray-400 hover:text-blue-400 hover:bg-blue-500/10 transition-all active:bg-blue-500/20"
                          >
                            <Edit3 size={15} />
                          </button>
                          <button
                            onClick={() => handleArchive(event)}
                            title="Archivia evento"
                            className="p-2 rounded-lg bg-white/5 text-gray-400 hover:text-yellow-400 hover:bg-yellow-500/10 transition-all active:bg-yellow-500/20"
                          >
                            <Archive size={15} />
                          </button>
                          <button
                            onClick={() => handleDelete(event.id)}
                            className="p-2 rounded-lg bg-white/5 text-gray-400 hover:text-red-400 hover:bg-red-500/10 transition-all active:bg-red-500/20"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                    </div>
                  ))
                )}
              </div>

                {/* Archived Events */}
                {events.filter(e => e.archived).length > 0 && (
                  <div className="mt-8">
                    <div className="flex items-center gap-2 mb-3">
                      <Archive size={16} className="text-gray-500" />
                      <h3 className="text-sm font-semibold text-gray-400">Archiviati ({events.filter(e => e.archived).length})</h3>
                    </div>
                    <div className="space-y-2">
                      {events.filter(e => e.archived).map((event) => (
                        <div
                          key={event.id}
                          className={`p-3 sm:p-4 rounded-xl bg-[#0a0a12] border transition-all flex items-center gap-3 sm:gap-4 ${
                            event.publish_at && new Date(event.publish_at) > new Date()
                              ? "border-orange-500/20 opacity-90 hover:opacity-100"
                              : "border-white/5 opacity-60 hover:opacity-80"
                          }`}
                        >
                          {event.flyer_url && (
                            <Image src={event.flyer_url} alt={event.title} width={48} height={48} className={`w-10 h-10 sm:w-12 sm:h-12 rounded-lg object-cover flex-shrink-0 ${event.publish_at && new Date(event.publish_at) > new Date() ? "" : "grayscale"}`} />
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="font-medium text-gray-400 truncate text-sm">{event.title}</h4>
                              {event.publish_at && new Date(event.publish_at) > new Date() && (
                                <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-400 text-[10px] font-medium border border-orange-500/25 flex-shrink-0">
                                  ⏰ {new Date(event.publish_at).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" })}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-[10px] text-gray-600 mt-0.5 flex-wrap">
                              <span>{new Date(event.created_at).toLocaleDateString("it-IT")}</span>
                              {event.reservation_total !== undefined && (
                                <span className="flex items-center gap-0.5"><Ticket size={8} />{event.reservation_total} prenot. · {event.reservation_used} entrati</span>
                              )}
                            </div>
                          </div>
                          <div className="flex gap-1.5 flex-shrink-0">
                            <button
                              onClick={() => {
                                setStatsEvent(event);
                                setStatsTessereCount(null);
                                setStatsExtraCount(null);
                                setTessereEntriesOpen(false);
                                setTessereEntries(null);
                                setStatsPrizesCount(null);
                                setPrizesEntriesOpen(false);
                                setStatsPrizesList(null);
                                setCardActivity(null);
                                setCardActivityOpen(null);
                                fetch(`/api/events/${event.id}/live-counts`).then((r) => r.json()).then((d) => { setStatsTessereCount(d.tessere ?? 0); setStatsExtraCount(d.extra ?? 0); }).catch(() => {});
                                fetch(`/api/admin/prizes?event_id=${event.id}`).then((r) => r.json()).then((d) => { if (Array.isArray(d)) setStatsPrizesCount(d.length); }).catch(() => {});
                                fetch(`/api/events/${event.id}/card-activity`).then((r) => r.json()).then((d) => setCardActivity(d)).catch(() => {});
                              }}
                              title="Statistiche evento"
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-purple-500/10 text-purple-400 hover:bg-purple-500/20 border border-purple-500/20 transition-all text-[11px] font-medium"
                            >
                              <BarChart2 size={13} />
                              <span className="hidden sm:inline">Statistiche</span>
                            </button>
                            {!(event.publish_at && new Date(event.publish_at) > new Date()) && (
                              <button
                                onClick={() => handleArchive(event)}
                                title="Ripristina evento"
                                className="p-2 rounded-lg bg-white/5 text-gray-500 hover:text-green-400 hover:bg-green-500/10 transition-all"
                              >
                                <ArchiveRestore size={14} />
                              </button>
                            )}
                            <button
                              onClick={() => handleEdit(event)}
                              className="p-2 rounded-lg bg-white/5 text-gray-500 hover:text-blue-400 hover:bg-blue-500/10 transition-all"
                            >
                              <Edit3 size={14} />
                            </button>
                            <button
                              onClick={() => handleDelete(event.id)}
                              className="p-2 rounded-lg bg-white/5 text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-all"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}


          </>)}

          {/* ─── Users Tab ─── */}
        {activeTab === "users" && (() => {
          const q = userSearch.toLowerCase().trim();
          const bySearch = q ? users.filter(u =>
            (u.name && u.name.toLowerCase().includes(q)) ||
            u.email.toLowerCase().includes(q) ||
            (u.phone && u.phone.includes(userSearch))
          ) : users;
          const matchesUserType = (u: typeof users[number], type: string) =>
            type === "NONE" ? u.source !== "registered" : u.userType === type;
          const userTypeCount = (type: string) => bySearch.filter(u => matchesUserType(u, type)).length;
          const filteredUsers = userTypeFilter === "all" ? bySearch : bySearch.filter(u => matchesUserType(u, userTypeFilter));
          const copyUserNames = () => {
            const names = filteredUsers.map(u => u.name || u.email).filter(Boolean);
            if (names.length === 0) { toast.error("Nessun nome da copiare"); return; }
            navigator.clipboard.writeText(names.join("\n"))
              .then(() => toast.success(`${names.length} nomi copiati!`))
              .catch(() => toast.error("Errore durante la copia"));
          };
          return (
          <div>
            <h2 className="text-base sm:text-lg font-bold mb-4">
              👥 Tutti gli Utenti ({users.length})
            </h2>
            {/* Search bar */}
            <div className="relative mb-3">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Cerca per nome, email o telefono..."
                className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all"
              />
              {userSearch && (
                <button onClick={() => setUserSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white">
                  <X size={14} />
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 sm:gap-3 mb-3">
              {[
                { type: "ERASMUS", label: "Erasmus", color: "text-green-400", border: "border-green-500/10" },
                { type: "UNIVERSITARIO", label: "Universitario", color: "text-blue-400", border: "border-blue-500/10" },
                { type: "ALTRO", label: "Altro", color: "text-purple-400", border: "border-purple-500/10" },
                { type: "TURISTA", label: "Turista", color: "text-yellow-400", border: "border-yellow-500/10" },
                { type: "NONE", label: "Non registrato", color: "text-gray-400", border: "border-white/10" },
              ].map(({ type, label, color, border }) => (
                <button
                  key={type}
                  onClick={() => setUserTypeFilter(prev => prev === type ? "all" : type)}
                  className={`text-left p-3 rounded-xl bg-[#0a0a12] border transition-all ${userTypeFilter === type ? "border-white/40 ring-1 ring-white/20" : border} hover:border-white/25`}
                >
                  <p className={`text-lg sm:text-xl font-bold ${color}`}>{userTypeCount(type)}</p>
                  <p className="text-[10px] text-gray-500">{label}</p>
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <p className="text-[11px] text-gray-500">
                {userTypeFilter === "all" ? "Tutti i tipi" : `Filtrato: ${userTypeFilter === "NONE" ? "Non registrato" : userTypeFilter.charAt(0) + userTypeFilter.slice(1).toLowerCase()}`}
                {userTypeFilter !== "all" && (
                  <button onClick={() => setUserTypeFilter("all")} className="ml-2 text-blue-400 hover:underline">Rimuovi</button>
                )}
              </p>
              <button
                onClick={copyUserNames}
                className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-600/20 text-blue-400 border border-blue-500/30 hover:bg-blue-600/30 transition-all active:scale-95"
              >
                <Copy size={12} /> Copia nomi
              </button>
            </div>
            <div className="space-y-2">
              {filteredUsers.length === 0 ? (
                <div className="text-center py-12 text-gray-500">
                  <Users size={40} className="mx-auto mb-3 text-gray-600" />
                  <p>Nessun utente trovato</p>
                </div>
              ) : (
                filteredUsers.map((user) => (
                    <div
                      key={user.id}
                      className="rounded-xl bg-[#0a0a12] border border-blue-500/10 animate-fade-in overflow-hidden"
                    >
                    <div className="p-3 sm:p-4 flex items-center justify-between gap-2 sm:gap-3">
                    <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                      <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-blue-500/10 flex items-center justify-center text-blue-400 text-xs sm:text-sm font-bold flex-shrink-0">
                        {(user.name?.[0] || user.email?.[0])?.toUpperCase() ?? "?"}
                      </div>
                      <div className="min-w-0 flex-1">
                        {user.name && (
                          <span className="text-xs sm:text-sm text-white font-medium truncate block">{user.name}</span>
                        )}
                        <span className={`truncate block ${user.name ? "text-[10px] sm:text-xs text-gray-400" : "text-xs sm:text-sm text-white"}`}>{user.email}</span>
                        {user.phone && (
                          <span className="text-[10px] sm:text-xs text-gray-500">{user.phone}</span>
                        )}
                        {user.source === "reservation" && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-yellow-500/10 text-yellow-400 border border-yellow-500/20 font-medium">solo prenotazione</span>
                        )}
                        {user.source === "group" && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-pink-500/10 text-pink-400 border border-pink-500/20 font-medium">Codice Gruppo</span>
                        )}
                        {user.userType && (
                          <span className={`inline-block text-[9px] px-1.5 py-0.5 rounded-full font-medium ${
                            user.userType === "ERASMUS" ? "bg-green-500/10 text-green-400 border border-green-500/20" :
                            user.userType === "UNIVERSITARIO" ? "bg-blue-500/10 text-blue-400 border border-blue-500/20" :
                            user.userType === "TURISTA" ? "bg-yellow-500/10 text-yellow-400 border border-yellow-500/20" :
                            "bg-purple-500/10 text-purple-400 border border-purple-500/20"
                          }`}>{user.userType}</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
                      <span className="text-[10px] sm:text-xs text-gray-500 hidden sm:inline">
                        {new Date(user.created_at).toLocaleDateString("it-IT")}
                      </span>
                        {(() => {
                          const card = cardsByEmail.get(user.email?.toLowerCase() ?? "");
                          if (!card) return null;
                          return (
                            <button
                              onClick={() => setViewingCard(card)}
                              title="Vedi tessera"
                              className="p-1.5 sm:p-2 rounded-lg bg-pink-500/15 text-pink-400 hover:bg-pink-500/25 transition-all"
                            >
                              <IdCard size={13} />
                            </button>
                          );
                        })()}
                        {user.phone ? (
                          <a
                            href={`https://wa.me/${user.phone.replace(/[^0-9+]/g, "")}?text=${encodeURIComponent(`Nuovo Evento! Guarda qui: ${typeof window !== "undefined" ? window.location.origin : "https://rumbaliguria.com"}`)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg bg-green-500/15 text-green-400 hover:bg-green-500/25 transition-all text-[10px] sm:text-xs font-medium"
                          >
                            <MessageCircle size={13} />
                            <span className="hidden xs:inline">WA</span>
                          </a>
                        ) : null}
                        {user.email?.startsWith("__link__") && (
                          <button
                            onClick={() => {
                              const opening = reassignLinkName !== user.name;
                              setReassignLinkName(opening ? (user.name ?? null) : null);
                              setReassignEventId("");
                            }}
                            title="Assegna questo link a un altro evento"
                            className={`flex items-center gap-1 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg transition-all text-[10px] sm:text-xs font-medium ${
                              reassignLinkName === user.name
                                ? "bg-blue-500/25 text-blue-300"
                                : "bg-blue-500/15 text-blue-400 hover:bg-blue-500/25"
                            }`}
                          >
                            🔗<span className="hidden xs:inline">Evento</span>
                          </button>
                        )}
                        <button
                          onClick={() => handleDeleteUser(user.id, user.email)}
                          className="p-1.5 sm:p-2 rounded-lg bg-white/5 text-gray-400 hover:text-red-400 hover:bg-red-500/10 transition-all active:bg-red-500/20"
                        >
                          <Trash2 size={14} />
                        </button>
                    </div>
                    </div>
                    {reassignLinkName === user.name && user.email?.startsWith("__link__") && (
                      <div className="px-3 sm:px-4 pb-3 sm:pb-4 pt-3 border-t border-white/5 flex items-end gap-2">
                        <div className="flex-1">
                          <label className="text-[10px] text-gray-400 mb-1 block">Nuovo evento per &quot;{user.name}&quot;</label>
                          <select
                            value={reassignEventId}
                            onChange={(e) => setReassignEventId(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-white text-xs focus:outline-none focus:border-blue-500/40 [color-scheme:dark]"
                          >
                            <option value="">Seleziona evento</option>
                            {events.filter(e => !e.archived).map(ev => (
                              <option key={ev.id} value={ev.id}>{ev.title}</option>
                            ))}
                          </select>
                        </div>
                        <button
                          onClick={() => handleReassignLink(user.name!)}
                          disabled={!reassignEventId || reassigning}
                          className="px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-500 transition-all disabled:opacity-50"
                        >
                          {reassigning ? "..." : "Conferma"}
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
          );
        })()}

            {/* ─── Reservations Tab ─── */}
            {activeTab === "reservations" && (
              <div>
                {/* Search bar */}
                <div className="relative mb-3">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                  <input
                    type="text"
                    value={reservationSearch}
                    onChange={(e) => setReservationSearch(e.target.value)}
                    placeholder="Cerca per nome o email..."
                    className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all"
                  />
                  {reservationSearch && (
                    <button onClick={() => setReservationSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white">
                      <X size={14} />
                    </button>
                  )}
                </div>
                {/* Event filter tabs — active events only, sorted by date asc */}
                {(() => {
                  const activeEvents = events
                    .filter(e => !e.archived)
                    .sort((a, b) => {
                      if (a.event_date_iso && b.event_date_iso) return a.event_date_iso.localeCompare(b.event_date_iso);
                      if (a.event_date_iso) return -1;
                      return 1;
                    });
                  const activeReservations = reservations.filter(r => !r.events?.archived);
                  return (
                <div className="flex gap-1.5 overflow-x-auto pb-2 mb-4 scrollbar-none">
                  <button
                    onClick={() => setSelectedEventFilter("all")}
                    className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${selectedEventFilter === "all" ? "bg-blue-600/20 text-blue-400 border border-blue-500/30" : "bg-white/5 text-gray-400 hover:bg-white/10"}`}
                  >
                    Tutti ({activeReservations.length})
                  </button>
                  {activeEvents.map(ev => {
                    const count = activeReservations.filter(r => r.events?.title === ev.title).length;
                    return (
                      <button
                        key={ev.id}
                        onClick={() => setSelectedEventFilter(ev.id)}
                        className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${selectedEventFilter === ev.id ? "bg-blue-600/20 text-blue-400 border border-blue-500/30" : "bg-white/5 text-gray-400 hover:bg-white/10"}`}
                      >
                        {ev.title} ({count})
                      </button>
                    );
                  })}
                </div>
                  );
                })()}

                {/* Stats for selected filter */}
                {(() => {
                  const activeReservations = reservations.filter(r => !r.events?.archived);
                  const byEvent = selectedEventFilter === "all"
                    ? activeReservations
                    : activeReservations.filter(r => r.events?.title === events.find(e => e.id === selectedEventFilter)?.title);
                  const q = reservationSearch.toLowerCase().trim();
                  const baseFiltered = q
                    ? byEvent.filter(r =>
                        r.user_name?.toLowerCase().includes(q) ||
                        r.user_email?.toLowerCase().includes(q)
                      )
                    : byEvent;
                  const usersByEmail = new Map(users.map(u => [u.email.toLowerCase(), u]));
                  const matchesType = (r: Reservation, type: string) => {
                    const ru = usersByEmail.get(r.user_email?.toLowerCase() ?? "");
                    return type === "NONE" ? ru?.source !== "registered" : ru?.userType === type;
                  };
                  const typeCount = (type: string) => baseFiltered.filter(r => matchesType(r, type)).length;
                  const filtered = reservationTypeFilter === "all"
                    ? baseFiltered
                    : baseFiltered.filter(r => matchesType(r, reservationTypeFilter));
                  const copyNames = () => {
                    const names = filtered
                      .filter(r => r.status !== "cancelled" && r.user_email && !r.user_email.startsWith("__link__") && r.user_email !== "__vip__" && r.user_email !== "__group__")
                      .map(r => r.user_name)
                      .filter(Boolean);
                    if (names.length === 0) { toast.error("Nessun nome da copiare"); return; }
                    navigator.clipboard.writeText(names.join("\n"))
                      .then(() => toast.success(`${names.length} nomi copiati!`))
                      .catch(() => toast.error("Errore durante la copia"));
                  };
                  return (
                    <>
                      <div className="grid grid-cols-3 gap-2 sm:gap-4 mb-4 sm:mb-6">
                        <div className="p-3 sm:p-4 rounded-xl bg-[#0a0a12] border border-blue-500/10 glow-border">
                          <div className="flex items-center gap-2 sm:gap-3">
                            <Ticket size={16} className="text-blue-400 flex-shrink-0" />
                            <div className="min-w-0">
                              <p className="text-lg sm:text-2xl font-bold text-white">{filtered.length}</p>
                              <p className="text-[10px] sm:text-xs text-gray-500">Totale</p>
                            </div>
                          </div>
                        </div>
                        <div className="p-3 sm:p-4 rounded-xl bg-[#0a0a12] border border-green-500/10">
                          <div className="flex items-center gap-2 sm:gap-3">
                            <CheckCircle size={16} className="text-green-400 flex-shrink-0" />
                            <div className="min-w-0">
                              <p className="text-lg sm:text-2xl font-bold text-green-400">{filtered.filter(r => r.status === "active").length}</p>
                              <p className="text-[10px] sm:text-xs text-gray-500">Attive</p>
                            </div>
                          </div>
                        </div>
                        <div className="p-3 sm:p-4 rounded-xl bg-[#0a0a12] border border-red-500/10">
                          <div className="flex items-center gap-2 sm:gap-3">
                            <XCircle size={16} className="text-red-400 flex-shrink-0" />
                            <div className="min-w-0">
                              <p className="text-lg sm:text-2xl font-bold text-red-400">{filtered.filter(r => r.status === "used").length}</p>
                              <p className="text-[10px] sm:text-xs text-gray-500">Entrati</p>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 sm:gap-4 mb-3">
                        {[
                          { type: "ERASMUS", label: "Erasmus", color: "text-green-400", border: "border-green-500/10" },
                          { type: "UNIVERSITARIO", label: "Universitario", color: "text-blue-400", border: "border-blue-500/10" },
                          { type: "ALTRO", label: "Altro", color: "text-purple-400", border: "border-purple-500/10" },
                          { type: "TURISTA", label: "Turista", color: "text-yellow-400", border: "border-yellow-500/10" },
                          { type: "NONE", label: "Non registrato", color: "text-gray-400", border: "border-white/10" },
                        ].map(({ type, label, color, border }) => (
                          <button
                            key={type}
                            onClick={() => setReservationTypeFilter(prev => prev === type ? "all" : type)}
                            className={`text-left p-3 sm:p-4 rounded-xl bg-[#0a0a12] border transition-all ${reservationTypeFilter === type ? "border-white/40 ring-1 ring-white/20" : border} hover:border-white/25`}
                          >
                            <p className={`text-lg sm:text-2xl font-bold ${color}`}>{typeCount(type)}</p>
                            <p className="text-[10px] sm:text-xs text-gray-500">{label}</p>
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center justify-between gap-2 mb-4 sm:mb-6">
                        <p className="text-[11px] text-gray-500">
                          {reservationTypeFilter === "all" ? "Tutti i tipi" : `Filtrato: ${reservationTypeFilter === "NONE" ? "Non registrato" : reservationTypeFilter.charAt(0) + reservationTypeFilter.slice(1).toLowerCase()}`}
                          {reservationTypeFilter !== "all" && (
                            <button onClick={() => setReservationTypeFilter("all")} className="ml-2 text-blue-400 hover:underline">Rimuovi</button>
                          )}
                        </p>
                        <button
                          onClick={copyNames}
                          className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-600/20 text-blue-400 border border-blue-500/30 hover:bg-blue-600/30 transition-all active:scale-95"
                        >
                          <Copy size={12} /> Copia nomi
                        </button>
                      </div>

                      {filtered.length > 0 && (
                        <div className="mb-4 sm:mb-6 p-3 sm:p-4 rounded-xl bg-[#0a0a12] border border-blue-500/10 glow-border">
                          <div className="flex items-center justify-between mb-2">
                            <p className="text-xs sm:text-sm text-gray-400">Entrati / Prenotati</p>
                            <p className="text-xs sm:text-sm font-bold text-white">
                              {filtered.filter(r => r.status === "used").length} / {filtered.length}
                            </p>
                          </div>
                          <div className="w-full h-3 rounded-full bg-white/5 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-blue-600 to-blue-400 transition-all duration-500"
                              style={{ width: `${(filtered.filter(r => r.status === "used").length / filtered.length) * 100}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {filtered.length === 0 ? (
                        <div className="text-center py-12 sm:py-16 text-gray-500">
                          <Ticket size={40} className="mx-auto mb-3 opacity-30" />
                          <p className="text-sm sm:text-base">Nessuna prenotazione</p>
                        </div>
                      ) : (
                        <div className="space-y-2 sm:space-y-3">
                          {filtered.map((r) => {
                              const ru = usersByEmail.get(r.user_email?.toLowerCase() ?? "");
                              return (
                              <div
                                key={r.id}
                                className={`p-3 sm:p-4 rounded-xl bg-[#0a0a12] border transition-all ${r.status === "used" ? "border-green-500/30 bg-green-950/20" : r.status === "cancelled" ? "border-gray-500/20 opacity-50" : "border-blue-500/10 glow-border"}`}
                              >
                                <div className="flex items-center justify-between gap-3">
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] sm:text-xs font-medium ${r.status === "used" ? "bg-green-500/15 text-green-400" : r.status === "cancelled" ? "bg-gray-500/10 text-gray-400" : "bg-blue-500/10 text-blue-400"}`}>
                                        {r.status === "used" ? <CheckCircle size={10} /> : r.status === "cancelled" ? <XCircle size={10} /> : <Ticket size={10} />}
                                        {r.status === "used" ? "Entrato" : r.status === "cancelled" ? "Cancellata" : "Attiva"}
                                      </span>
                                      <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-medium ${ru?.source === "registered" ? "bg-blue-500/10 text-blue-400 border border-blue-500/20" : "bg-yellow-500/10 text-yellow-400 border border-yellow-500/20"}`}>
                                        {ru?.source === "registered" ? "Registrato" : "Solo prenotazione"}
                                      </span>
                                      {ru?.userType && (
                                        <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-medium ${
                                          ru.userType === "ERASMUS" ? "bg-green-500/10 text-green-400 border border-green-500/20" :
                                          ru.userType === "UNIVERSITARIO" ? "bg-blue-500/10 text-blue-400 border border-blue-500/20" :
                                          ru.userType === "TURISTA" ? "bg-yellow-500/10 text-yellow-400 border border-yellow-500/20" :
                                          "bg-purple-500/10 text-purple-400 border border-purple-500/20"
                                        }`}>{ru.userType}</span>
                                      )}
                                      {(() => {
                                        const card = cardsByEmail.get(r.user_email?.toLowerCase() ?? "");
                                        if (!card) return null;
                                        return (
                                          <button
                                            onClick={() => setViewingCard(card)}
                                            title="Vedi tessera"
                                            className="p-0.5 rounded-full text-pink-400 hover:bg-pink-500/10 transition-all"
                                          >
                                            <IdCard size={13} />
                                          </button>
                                        );
                                      })()}
                                      {selectedEventFilter === "all" && r.events && (
                                        <span className="text-[10px] text-gray-500 truncate">{r.events.title}</span>
                                      )}
                                    </div>
                                    <p className={`text-sm sm:text-base font-semibold truncate ${r.status === "used" ? "text-green-300" : "text-white"}`}>{r.user_name}</p>
                                    <p className="text-[10px] sm:text-xs text-gray-400 truncate">{r.user_email}</p>
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1">
                                      <span className="text-[10px] sm:text-xs text-gray-400">
                                        <Users size={10} className="inline mr-1" />
                                        {r.guest_count} {r.guest_count === 1 ? "persona" : "persone"}
                                      </span>
                                      <span className="text-[10px] sm:text-xs text-gray-400 font-mono">{r.code}</span>
                                    </div>
                                  </div>
                                  {/* Botones */}
                                  <div className="flex items-center gap-2 flex-shrink-0">
                                    {r.status === "cancelled" ? (
                                      <button
                                        onClick={() => handleRestoreReservation(r.id)}
                                        title="Ripristina prenotazione"
                                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-yellow-500/10 text-yellow-400 hover:bg-yellow-500/20 border border-yellow-500/20 transition-all active:scale-95"
                                      >
                                        <RotateCcw size={13} />
                                        <span className="hidden sm:inline">Ripristina</span>
                                      </button>
                                    ) : (
                                      <>
                                        <div className="flex flex-col items-center gap-1">
                                          <button
                                            onClick={() => handleToggleCheckIn(r)}
                                            title={r.status === "used" ? "Segna come non entrato" : "Segna come entrato"}
                                            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 ${
                                              r.status === "used"
                                                ? "bg-green-500/20 text-green-400 hover:bg-green-500/10 border border-green-500/30"
                                                : "bg-white/5 text-gray-400 hover:bg-green-500/15 hover:text-green-400 border border-white/10 hover:border-green-500/30"
                                            }`}
                                          >
                                            <CheckCircle size={14} />
                                            <span className="hidden sm:inline">{r.status === "used" ? "Entrato" : "Check-in"}</span>
                                          </button>
                                          {r.status === "used" && r.checked_in_at && (
                                            <span className="text-[9px] text-green-400/70 whitespace-nowrap">
                                              {new Date(r.checked_in_at).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                                            </span>
                                          )}
                                        </div>
                                        {r.status === "active" && (
                                          <button
                                            onClick={() => handleCancelReservation(r.id)}
                                            title="Cancella prenotazione"
                                            className="p-2 rounded-xl bg-red-500/10 text-red-400 hover:bg-red-500/20 border border-red-500/20 transition-all active:scale-95"
                                          >
                                            <Trash2 size={13} />
                                          </button>
                                        )}
                                      </>
                                    )}
                                  </div>
                                </div>
                              </div>
                              );
                          })}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

          {/* ─── Gallery Tab ─── */}
          {activeTab === "gallery" && (
            <div>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base sm:text-lg font-bold">🖼️ Galleria ({gallery.length} file)</h2>
                <label className="flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-500 transition-all text-xs sm:text-sm font-medium cursor-pointer active:scale-95">
                  <Upload size={14} />
                  {galleryUploading ? "Caricamento..." : "Aggiungi"}
                  <input
                    type="file"
                    accept="image/*,video/*"
                    multiple
                    onChange={handleGalleryUpload}
                    className="hidden"
                    disabled={galleryUploading}
                  />
                </label>
              </div>

              <p className="text-xs text-gray-500 mb-4">Carica foto e video che appariranno nella galleria del sito. Accetta immagini e video.</p>

              {gallery.length === 0 ? (
                <div className="text-center py-16 text-gray-500">
                  <Images size={40} className="mx-auto mb-3 opacity-30" />
                  <p className="text-sm">Nessun file nella galleria</p>
                  <p className="text-xs text-gray-600 mt-1">Carica foto o video dal bottone sopra</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                  {gallery.map((item) => (
                    <div key={item.id} className="relative rounded-xl overflow-hidden border border-white/5 bg-black">
                      {item.type === "video" ? (
                        <div className="relative aspect-square flex items-center justify-center bg-black">
                          <video src={item.url} className="w-full h-full object-cover" muted playsInline />
                          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                            <div className="w-10 h-10 rounded-full bg-black/50 flex items-center justify-center">
                              <Video size={20} className="text-white" />
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="relative aspect-square">
                          <Image src={item.url} alt="Galleria" fill sizes="(max-width:640px) 33vw, 180px" className="object-cover" />
                        </div>
                      )}
                      {/* Delete button — always visible on mobile */}
                      <button
                        onClick={() => {
                          if (confirm("Eliminare questo file dalla galleria?")) {
                            handleDeleteGalleryItem(item.id);
                          }
                        }}
                        className="absolute top-1.5 right-1.5 p-2 rounded-full bg-black/70 text-white hover:bg-red-500 active:bg-red-600 transition-all"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* ─── Foto Hero (fondo rotativo della home) ─── */}
              <div className="mt-8 pt-6 border-t border-white/10">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-base sm:text-lg font-bold">🎬 Foto Hero ({heroPhotos.length})</h2>
                  <label className="flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl bg-pink-600 text-white hover:bg-pink-500 transition-all text-xs sm:text-sm font-medium cursor-pointer active:scale-95">
                    <Upload size={14} />
                    {heroPhotoUploading ? "Caricamento..." : "Aggiungi"}
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleHeroPhotoUpload}
                      className="hidden"
                      disabled={heroPhotoUploading}
                    />
                  </label>
                </div>
                <p className="text-xs text-gray-500 mb-4">Foto che ruotano di sfondo nella Hero della home page (una ogni minuto). Aggiungine o toglline quante vuoi, quando vuoi.</p>

                {heroPhotos.length === 0 ? (
                  <div className="text-center py-12 text-gray-500">
                    <Images size={32} className="mx-auto mb-3 opacity-30" />
                    <p className="text-sm">Nessuna foto per la Hero</p>
                    <p className="text-xs text-gray-600 mt-1">Senza foto, la Hero mostra solo lo sfondo con le luci</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                    {heroPhotos.map((item) => (
                      <div key={item.id} className="relative rounded-xl overflow-hidden border border-white/5 bg-black">
                        <div className="relative aspect-square">
                          <Image src={item.url} alt="Foto Hero" fill sizes="(max-width:640px) 50vw, 180px" className="object-cover" />
                        </div>
                        <button
                          onClick={() => {
                            if (confirm("Rimuovere questa foto dalla Hero?")) {
                              handleDeleteHeroPhoto(item.id);
                            }
                          }}
                          className="absolute top-1.5 right-1.5 p-2 rounded-full bg-black/70 text-white hover:bg-red-500 active:bg-red-600 transition-all"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

            {/* ─── Rentals Tab ─── */}
            {activeTab === "rentals" && (
              <div>
                {/* Header + config */}
                <div className="flex flex-col gap-3 mb-4">
                  {/* Section name */}
                  <div className="flex items-center gap-2">
                    {editSectionName ? (
                      <div className="flex items-center gap-2 flex-1">
                        <input
                          autoFocus
                          value={rentalConfig.section_name}
                          onChange={e => setRentalConfig(p => ({ ...p, section_name: e.target.value }))}
                          className="flex-1 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40"
                        />
                        <button onClick={() => { handleUpdateRentalConfig("section_name", rentalConfig.section_name); setEditSectionName(false); }} className="px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-medium">Salva</button>
                        <button onClick={() => setEditSectionName(false)} className="px-3 py-2 rounded-xl bg-white/5 text-gray-400 text-xs">Annulla</button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 flex-1">
                        <h2 className="text-base sm:text-lg font-bold text-white">{rentalConfig.section_name}</h2>
                        <button onClick={() => setEditSectionName(true)} className="p-1.5 rounded-lg bg-white/5 text-gray-400 hover:text-white transition-all"><PencilLine size={13} /></button>
                      </div>
                    )}
                  </div>
                  {/* Button name */}
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-gray-500">Nome tasto:</span>
                    {editButtonName ? (
                      <div className="flex items-center gap-2 flex-1">
                        <input
                          autoFocus
                          value={rentalConfig.button_name}
                          onChange={e => setRentalConfig(p => ({ ...p, button_name: e.target.value }))}
                          className="flex-1 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40"
                        />
                        <button onClick={() => { handleUpdateRentalConfig("button_name", rentalConfig.button_name); setEditButtonName(false); }} className="px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-medium">Salva</button>
                        <button onClick={() => setEditButtonName(false)} className="px-3 py-2 rounded-xl bg-white/5 text-gray-400 text-xs">Annulla</button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-white font-medium bg-white/5 px-2 py-1 rounded-lg">{rentalConfig.button_name}</span>
                        <button onClick={() => setEditButtonName(true)} className="p-1.5 rounded-lg bg-white/5 text-gray-400 hover:text-white transition-all"><PencilLine size={13} /></button>
                      </div>
                    )}
                  </div>
                  {/* Add button */}
                  <div className="flex justify-between items-center">
                    <span className="text-xs text-gray-500">{rentalConfig.items.length}/50 attrezzature</span>
                    <button
                      onClick={() => { setEditingRental(null); setRentalForm({ name: "", description: "", price: "", duration: "", photos: [], contact_phone: "", contact_email: "", available: true }); setShowRentalForm(true); }}
                      disabled={rentalConfig.items.length >= 50}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-medium hover:bg-blue-500 transition-all active:scale-95 disabled:opacity-40"
                    >
                      <Plus size={14} /> Aggiungi
                    </button>
                  </div>
                </div>

                {/* Rental form */}
                {showRentalForm && (
                  <div className="mb-4 p-4 rounded-xl bg-[#0a0a12] border border-blue-500/20 space-y-3">
                    <h3 className="text-sm font-bold text-white">{editingRental ? "✏️ Modifica" : "➕ Nuovo"} Attrezzatura</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs text-gray-400 mb-1 block">Nome *</label>
                        <input value={rentalForm.name || ""} onChange={e => setRentalForm(p => ({ ...p, name: e.target.value }))} placeholder="es. Casse JBL" className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40" />
                      </div>
                      <div>
                        <label className="text-xs text-gray-400 mb-1 block">Prezzo</label>
                        <input value={rentalForm.price || ""} onChange={e => setRentalForm(p => ({ ...p, price: e.target.value }))} placeholder="es. €50/giorno" className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40" />
                      </div>
                      <div>
                        <label className="text-xs text-gray-400 mb-1 block">Durata / Disponibilità</label>
                        <input value={rentalForm.duration || ""} onChange={e => setRentalForm(p => ({ ...p, duration: e.target.value }))} placeholder="es. Minimo 1 giorno" className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40" />
                      </div>
                      <div>
                        <label className="text-xs text-gray-400 mb-1 block">Telefono / WhatsApp</label>
                        <input value={rentalForm.contact_phone || ""} onChange={e => setRentalForm(p => ({ ...p, contact_phone: e.target.value }))} placeholder="+39 123 456 7890" className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40" />
                      </div>
                      <div>
                        <label className="text-xs text-gray-400 mb-1 block">Email / Gmail</label>
                        <input value={rentalForm.contact_email || ""} onChange={e => setRentalForm(p => ({ ...p, contact_email: e.target.value }))} placeholder="email@gmail.com" className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40" />
                      </div>
                      <div className="flex items-center gap-2 pt-4">
                        <button onClick={() => setRentalForm(p => ({ ...p, available: !p.available }))} className={`w-10 h-6 rounded-full transition-all flex-shrink-0 ${rentalForm.available ? "bg-green-500" : "bg-white/10"}`}>
                          <div className={`w-5 h-5 bg-white rounded-full transition-all mx-0.5 ${rentalForm.available ? "translate-x-4" : "translate-x-0"}`} />
                        </button>
                        <span className="text-xs text-gray-400">{rentalForm.available ? "Disponibile" : "Occupato"}</span>
                      </div>
                    </div>
                    <div>
                      <label className="text-xs text-gray-400 mb-1 block">Descrizione</label>
                      <textarea value={rentalForm.description || ""} onChange={e => setRentalForm(p => ({ ...p, description: e.target.value }))} rows={2} placeholder="Descrivi l'attrezzatura..." className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40 resize-none" />
                    </div>
                    <div
                      onClick={() => setRentalForm(p => ({ ...p, feesToBuyer: !p.feesToBuyer }))}
                      className="flex items-center gap-2.5 p-2.5 rounded-lg cursor-pointer bg-white/5 border border-white/10"
                    >
                      <div className={`w-9 h-5 rounded-full transition-all flex-shrink-0 ${rentalForm.feesToBuyer ? "bg-blue-500" : "bg-white/10"}`}>
                        <div className={`w-4 h-4 bg-white rounded-full transition-all mt-0.5 ${rentalForm.feesToBuyer ? "translate-x-4" : "translate-x-0.5"}`} />
                      </div>
                      <span className="text-xs text-gray-300">Il cliente paga anche la commissione Stripe (default per il link di pagamento)</span>
                    </div>
                    <div>
                      <label className="text-xs text-gray-400 mb-1 block">Termini e condizioni (opzionale, default per il link di pagamento)</label>
                      <textarea
                        value={rentalForm.terms || ""}
                        onChange={e => setRentalForm(p => ({ ...p, terms: e.target.value }))}
                        rows={2}
                        maxLength={1000}
                        placeholder="es. Il noleggio non prevede rimborso in caso di danni."
                        className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40 resize-none"
                      />
                    </div>
                    {/* Photos */}
                    <div>
                      <label className="text-xs text-gray-400 mb-2 block">Foto</label>
                      <div className="flex flex-wrap gap-2 mb-2">
                        {(rentalForm.photos || []).map((url, i) => (
                          <div key={i} className="relative w-16 h-16 rounded-lg overflow-hidden">
                            <Image src={url} alt="" fill sizes="64px" className="object-cover" />
                            <button onClick={() => setRentalForm(p => ({ ...p, photos: (p.photos || []).filter((_, j) => j !== i) }))} className="absolute top-0.5 right-0.5 p-0.5 bg-black/70 rounded-full text-white"><X size={10} /></button>
                          </div>
                        ))}
                        <label className="w-16 h-16 rounded-lg border border-dashed border-white/20 flex items-center justify-center cursor-pointer hover:border-blue-500/40 transition-all">
                          <Plus size={18} className="text-gray-500" />
                          <input type="file" accept="image/*" multiple className="hidden" onChange={e => e.target.files && handleRentalPhotoUpload(e.target.files)} />
                        </label>
                      </div>
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button onClick={handleSaveRental} disabled={rentalSaving || !rentalForm.name} className="flex-1 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-500 disabled:opacity-40 transition-all active:scale-95">
                        {rentalSaving ? "Salvataggio..." : editingRental ? "Aggiorna" : "Aggiungi"}
                      </button>
                      <button onClick={() => { setShowRentalForm(false); setEditingRental(null); }} className="flex-1 py-2.5 rounded-xl bg-white/5 text-gray-300 text-sm font-medium hover:bg-white/10 transition-all active:scale-95">Annulla</button>
                    </div>
                  </div>
                )}

                {/* Items list */}
                {rentalConfig.items.length === 0 ? (
                  <div className="text-center py-16 text-gray-500">
                    <Package size={40} className="mx-auto mb-3 opacity-30" />
                    <p className="text-sm">Nessuna attrezzatura</p>
                    <p className="text-xs text-gray-600 mt-1">Aggiungi la prima dal bottone sopra</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Active items */}
                    <div className="space-y-2">
                      {rentalConfig.items.filter(i => !i.archived).map(item => (
                        <div key={item.id} className={`p-3 sm:p-4 rounded-xl bg-[#0a0a12] border transition-all ${item.available ? "border-blue-500/10" : "border-gray-500/10"}`}>
                          <div className="flex items-start gap-3">
                            {item.photos[0] && <Image src={item.photos[0]} alt="" width={64} height={64} className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl object-cover flex-shrink-0" />}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap mb-1">
                                <span className="font-semibold text-sm text-white truncate">{item.name}</span>
                                <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${item.available ? "bg-green-500/15 text-green-400" : "bg-gray-500/10 text-gray-400"}`}>{item.available ? "Disponibile" : "Occupato"}</span>
                              </div>
                              {item.price && <p className="text-xs text-blue-400 font-medium">{item.price}</p>}
                              {item.duration && <p className="text-[10px] text-gray-500">{item.duration}</p>}
                              <div className="flex gap-3 mt-1 flex-wrap">
                                {item.contact_phone && <span className="text-[10px] text-gray-400 flex items-center gap-1"><Phone size={9} />{item.contact_phone}</span>}
                                {item.contact_email && <span className="text-[10px] text-gray-400 flex items-center gap-1"><Mail size={9} />{item.contact_email}</span>}
                              </div>
                            </div>
                            <div className="flex flex-col gap-1.5 flex-shrink-0">
                              <button onClick={() => (rentalPaymentItem?.id === item.id ? setRentalPaymentItem(null) : openRentalPaymentForm(item))} className={`p-1.5 rounded-lg transition-all active:scale-95 ${rentalPaymentItem?.id === item.id ? "bg-blue-500/20 text-blue-400" : "bg-white/5 text-gray-400 hover:text-blue-400 hover:bg-blue-500/10"}`} title="Link di pagamento"><CreditCard size={13} /></button>
                              <button onClick={() => { setEditingRental(item); setRentalForm({ ...item }); setShowRentalForm(true); }} className="p-1.5 rounded-lg bg-white/5 text-gray-400 hover:text-blue-400 hover:bg-blue-500/10 transition-all active:scale-95" title="Modifica"><Edit3 size={13} /></button>
                              <button onClick={() => handleArchiveRental(item)} className="p-1.5 rounded-lg bg-white/5 text-gray-400 hover:text-yellow-400 hover:bg-yellow-500/10 transition-all active:scale-95" title="Archivia"><Archive size={13} /></button>
                              <button onClick={() => handleDeleteRental(item.id)} className="p-1.5 rounded-lg bg-white/5 text-gray-400 hover:text-red-400 hover:bg-red-500/10 transition-all active:scale-95" title="Elimina"><Trash2 size={13} /></button>
                            </div>
                          </div>
                          {item.photos.length > 1 && (
                            <div className="flex gap-1.5 mt-2 overflow-x-auto">
                              {item.photos.slice(1).map((url, i) => <Image key={i} src={url} alt="" width={40} height={40} className="w-10 h-10 rounded-lg object-cover flex-shrink-0" />)}
                            </div>
                          )}
                          {rentalPaymentItem?.id === item.id && (
                            <div className="mt-3 p-3 rounded-xl bg-blue-500/5 border border-blue-500/20 space-y-2.5">
                              <p className="text-xs font-semibold text-blue-400 flex items-center gap-1.5"><CreditCard size={13} /> Link di pagamento — {item.name}</p>
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <div>
                                  <label className="text-[10px] text-gray-500 mb-1 block">Prezzo concordato (€)</label>
                                  <input value={rentalPaymentPrice} onChange={e => setRentalPaymentPrice(e.target.value)} placeholder="50" inputMode="decimal" className="w-full px-2.5 py-2 rounded-lg bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40" />
                                </div>
                                <div>
                                  <label className="text-[10px] text-gray-500 mb-1 block">Nome cliente</label>
                                  <input value={rentalPaymentCustomerName} onChange={e => setRentalPaymentCustomerName(e.target.value)} placeholder="es. Disco XYZ" className="w-full px-2.5 py-2 rounded-lg bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40" />
                                </div>
                                <div>
                                  <label className="text-[10px] text-gray-500 mb-1 block">Email cliente *</label>
                                  <input value={rentalPaymentEmail} onChange={e => setRentalPaymentEmail(e.target.value)} placeholder="mario@email.com" className="w-full px-2.5 py-2 rounded-lg bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40" />
                                </div>
                              </div>
                              <div
                                onClick={() => setRentalPaymentFeesToBuyer((v) => !v)}
                                className="flex items-center gap-2.5 p-2.5 rounded-lg cursor-pointer bg-white/5 border border-white/10"
                              >
                                <div className={`w-9 h-5 rounded-full transition-all flex-shrink-0 ${rentalPaymentFeesToBuyer ? "bg-blue-500" : "bg-white/10"}`}>
                                  <div className={`w-4 h-4 bg-white rounded-full transition-all mt-0.5 ${rentalPaymentFeesToBuyer ? "translate-x-4" : "translate-x-0.5"}`} />
                                </div>
                                <span className="text-xs text-gray-300">Il cliente paga anche la commissione Stripe</span>
                              </div>
                              <div>
                                <label className="text-[10px] text-gray-500 mb-1 block">Termini e condizioni (opzionale)</label>
                                <textarea
                                  value={rentalPaymentTerms}
                                  onChange={(e) => setRentalPaymentTerms(e.target.value)}
                                  placeholder="es. Il noleggio non prevede rimborso in caso di danni."
                                  rows={2}
                                  maxLength={1000}
                                  className="w-full px-2.5 py-2 rounded-lg bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-blue-500/40 resize-none"
                                />
                              </div>
                              <button onClick={handleGenerateRentalPaymentLink} disabled={rentalPaymentGenerating} className="w-full py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-500 disabled:opacity-40 transition-all active:scale-95">
                                {rentalPaymentGenerating ? "Generazione..." : "Genera link di pagamento"}
                              </button>
                              {rentalPaymentLink && (
                                <div className="space-y-2 pt-1">
                                  <div className="flex items-center gap-2">
                                    <input readOnly value={rentalPaymentLink} className="flex-1 px-2.5 py-2 rounded-lg bg-white/5 border border-white/10 text-gray-300 text-xs truncate" />
                                    <button onClick={() => { navigator.clipboard.writeText(rentalPaymentLink); toast.success("Link copiato!"); }} className="p-2 rounded-lg bg-white/5 text-gray-400 hover:text-white transition-all active:scale-95" title="Copia"><Copy size={14} /></button>
                                  </div>
                                  <button onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(rentalPaymentLink)}`, "_blank")} className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-green-600/90 text-white text-xs font-medium hover:bg-green-500 transition-all active:scale-95">
                                    <MessageCircle size={14} /> Condividi su WhatsApp
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                      {rentalConfig.items.filter(i => !i.archived).length === 0 && (
                        <p className="text-xs text-gray-600 text-center py-4">Nessuna attrezzatura attiva</p>
                      )}
                    </div>

                    {/* Archived items */}
                    {rentalConfig.items.filter(i => i.archived).length > 0 && (
                      <div className="mt-4">
                        <div className="flex items-center gap-2 mb-2">
                          <Archive size={13} className="text-gray-500" />
                          <span className="text-xs text-gray-500 font-medium">Archiviate ({rentalConfig.items.filter(i => i.archived).length})</span>
                        </div>
                        <div className="space-y-2">
                          {rentalConfig.items.filter(i => i.archived).map(item => (
                            <div key={item.id} className="p-3 rounded-xl bg-[#0a0a12] border border-gray-500/10 opacity-60">
                              <div className="flex items-center gap-3">
                                {item.photos[0] && <Image src={item.photos[0]} alt="" width={40} height={40} className="w-10 h-10 rounded-lg object-cover flex-shrink-0 grayscale" />}
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm text-gray-400 truncate">{item.name}</p>
                                  {item.price && <p className="text-[10px] text-gray-600">{item.price}</p>}
                                </div>
                                <div className="flex gap-1.5 flex-shrink-0">
                                  <button onClick={() => handleArchiveRental(item)} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 text-gray-400 hover:text-green-400 hover:bg-green-500/10 transition-all text-[11px]" title="Ripristina">
                                    <ArchiveRestore size={12} />
                                    <span className="hidden sm:inline">Ripristina</span>
                                  </button>
                                  <button onClick={() => handleDeleteRental(item.id)} className="p-1.5 rounded-lg bg-white/5 text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-all" title="Elimina definitivamente">
                                    <Trash2 size={12} />
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ─── Tessere (Cards) Tab ─── */}
            {activeTab === "cards" && <CardsPanel />}

            {/* ─── Settings Tab ─── */}
            {activeTab === "settings" && (
              <div>
                <h2 className="text-base sm:text-lg font-bold mb-4">
                  ⚙️ Impostazioni Admin
                </h2>
                <div className="max-w-md space-y-4">

                  {/* Color Picker */}
                  <div className="p-4 sm:p-6 rounded-xl bg-[#0a0a12] border border-blue-500/10 glow-border space-y-4">
                    <p className="text-sm font-medium text-white">🎨 Colore Tema Sito</p>
                    <p className="text-xs text-gray-500">Il colore scelto sarà applicato a tutti gli utenti che visitano il sito.</p>
                    <div className="grid grid-cols-4 gap-3">
                      {[
                        { color: "#3b82f6", label: "Blu" },
                        { color: "#8b5cf6", label: "Viola" },
                        { color: "#ec4899", label: "Rosa" },
                        { color: "#ef4444", label: "Rosso" },
                        { color: "#f59e0b", label: "Oro" },
                        { color: "#10b981", label: "Verde" },
                        { color: "#06b6d4", label: "Azzurro" },
                        { color: "#f97316", label: "Arancio" },
                      ].map(({ color, label }) => (
                        <button
                          key={color}
                          title={label}
                          onClick={() => handleSaveColor(color)}
                          disabled={colorSaving}
                          className="flex flex-col items-center gap-1.5 p-2 rounded-xl transition-all hover:scale-105 active:scale-95 disabled:opacity-50"
                          style={{ background: accentColor === color ? `${color}20` : "transparent", border: `2px solid ${accentColor === color ? color : "transparent"}` }}
                        >
                          <div className="w-8 h-8 rounded-full" style={{ background: color }} />
                          <span className="text-[10px] text-gray-400">{label}</span>
                        </button>
                      ))}
                    </div>
                    {colorSaving && <p className="text-xs text-blue-400 text-center">Salvataggio...</p>}
                  </div>

                  <div className="p-4 sm:p-6 rounded-xl bg-[#0a0a12] border border-blue-500/10 glow-border space-y-4">
                    <p className="text-sm text-gray-400">Cambia le credenziali di accesso al pannello admin.</p>
                  <div>
                      <label className="text-sm text-gray-400 mb-1 block">Password Attuale *</label>
                      <div className="relative">
                        <input
                          type={showCredCurrentPass ? "text" : "password"}
                          value={credCurrentPass}
                          onChange={(e) => setCredCurrentPass(e.target.value)}
                          className="w-full px-4 py-3 pr-12 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all text-base"
                          placeholder="Inserisci la password attuale"
                        />
                        <button
                          type="button"
                          onClick={() => setShowCredCurrentPass(!showCredCurrentPass)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-500 hover:text-gray-300 transition-colors"
                        >
                          {showCredCurrentPass ? <EyeOff size={18} /> : <Eye size={18} />}
                        </button>
                      </div>
                    </div>
                  <div>
                    <label className="text-sm text-gray-400 mb-1 block">Nuovo Username *</label>
                    <input
                      type="text"
                      value={credNewUser}
                      onChange={(e) => setCredNewUser(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all text-base"
                      placeholder="Nuovo username"
                    />
                  </div>
                  <div>
                      <label className="text-sm text-gray-400 mb-1 block">Nuova Password *</label>
                      <div className="relative">
                        <input
                          type={showCredNewPass ? "text" : "password"}
                          value={credNewPass}
                          onChange={(e) => setCredNewPass(e.target.value)}
                          className="w-full px-4 py-3 pr-12 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all text-base"
                          placeholder="Nuova password"
                        />
                        <button
                          type="button"
                          onClick={() => setShowCredNewPass(!showCredNewPass)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-500 hover:text-gray-300 transition-colors"
                        >
                          {showCredNewPass ? <EyeOff size={18} /> : <Eye size={18} />}
                        </button>
                      </div>
                    </div>
                    <button
                      onClick={handleCredentialsUpdate}
                      disabled={credSaving}
                      className="w-full py-3.5 sm:py-3 rounded-xl bg-gradient-to-r from-blue-600 to-blue-500 text-white font-semibold hover:from-blue-500 hover:to-blue-400 transition-all duration-300 disabled:opacity-50 flex items-center justify-center gap-2 glow-blue-sm text-base active:scale-[0.98]"
                    >
                      <Lock size={18} />
                      {credSaving ? "Salvataggio..." : "Aggiorna Credenziali"}
                    </button>
                </div>
                <p className="text-xs text-gray-600">
                  Dopo aver cambiato le credenziali, dovrai usare le nuove al prossimo accesso.
                </p>
          </div>

          {/* Verifica in due passaggi (2FA) */}
          <div className="p-4 sm:p-6 rounded-xl bg-[#0a0a12] border border-blue-500/10 glow-border space-y-4">
            <div className="flex items-center gap-2">
              <Lock size={16} style={{ color: accentColor }} />
              <p className="text-sm font-medium text-white">Verifica in due passaggi</p>
            </div>
            <p className="text-xs text-gray-500">
              Dopo username e password, l&apos;accesso richiede un codice a 6 cifre inviato via email o WhatsApp.
              Se non imposti né email né WhatsApp, l&apos;accesso resta con sola password.
            </p>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-sm text-gray-300">Richiedi il codice all&apos;accesso</span>
              <input
                type="checkbox"
                checked={sec2FA}
                onChange={(e) => setSec2FA(e.target.checked)}
                className="w-4 h-4 accent-blue-500"
              />
            </label>

            <div>
              <label className="text-sm text-gray-400 mb-1 block">Email per il codice</label>
              <input
                type="email"
                value={secEmail}
                onChange={(e) => setSecEmail(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all text-base"
                placeholder="admin@esempio.com"
              />
            </div>

            <div>
              <label className="text-sm text-gray-400 mb-1 block">Numero WhatsApp (formato internazionale)</label>
              <input
                type="tel"
                value={secPhone}
                onChange={(e) => setSecPhone(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all text-base"
                placeholder="+39 333 1234567"
              />
            </div>

            <div>
              <label className="text-sm text-gray-400 mb-1 block">
                API key CallMeBot {secApiKeySet && <span className="text-green-500">(configurata)</span>}
              </label>
              <input
                type="text"
                value={secApiKey}
                onChange={(e) => setSecApiKey(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all text-base"
                placeholder={secApiKeySet ? "•••••••• (lascia vuoto per non cambiare)" : "Es. 123456"}
              />
              <p className="text-[11px] text-gray-600 mt-1 leading-relaxed">
                Per ottenerla: salva il numero <strong>+34 644 51 95 23</strong> in rubrica e inviagli su WhatsApp
                il messaggio <em>&quot;I allow callmebot to send me messages&quot;</em>. Riceverai la tua API key.
              </p>
            </div>

            <div>
              <label className="text-sm text-gray-400 mb-1 block">Password attuale *</label>
              <input
                type="password"
                value={secCurrentPass}
                onChange={(e) => setSecCurrentPass(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/40 transition-all text-base"
                placeholder="Conferma con la password del pannello"
              />
            </div>

            <button
              onClick={handleSecurityUpdate}
              disabled={secSaving}
              className="w-full py-3.5 sm:py-3 rounded-xl bg-gradient-to-r from-blue-600 to-blue-500 text-white font-semibold hover:from-blue-500 hover:to-blue-400 transition-all duration-300 disabled:opacity-50 flex items-center justify-center gap-2 glow-blue-sm text-base active:scale-[0.98]"
            >
              <Lock size={18} />
              {secSaving ? "Salvataggio..." : "Salva sicurezza"}
            </button>
          </div>
        </div>
      )}
        </div>
        </div>

      {/* ─── Scan event picker: pick WHICH event to control ─── */}
      {showScanEventPicker && (
        <div className="fixed inset-0 z-[200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#0a0a12] border border-white/10 rounded-2xl p-5 space-y-3 max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between flex-shrink-0">
              <h2 className="text-white font-bold text-lg">Che evento controlli?</h2>
              <button onClick={() => setShowScanEventPicker(false)} className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/5">
                <X size={18} />
              </button>
            </div>
            <p className="text-gray-500 text-xs flex-shrink-0">Un solo scanner per biglietti e tessere di questo evento.</p>
            <div className="overflow-y-auto space-y-2">
              {events.filter(e => !e.archived).length === 0 && (
                <p className="text-gray-500 text-sm text-center py-4">Nessun evento attivo</p>
              )}
              {events.filter(e => !e.archived).map(e => (
                <button
                  key={e.id}
                  onClick={() => {
                    setScanEventId(e.id);
                    setShowScanEventPicker(false);
                    setShowScanner(true);
                    fetch(`/api/events/${e.id}/live-counts`).then((r) => r.json()).then(setLiveCounts).catch(() => {});
                  }}
                  className="w-full flex items-center gap-3 p-3 rounded-xl bg-white/5 border border-white/10 hover:border-green-500/40 hover:bg-green-500/5 transition-all text-left"
                >
                  <div className="w-9 h-9 rounded-full bg-green-500/15 border border-green-500/30 flex items-center justify-center flex-shrink-0">
                    <Ticket size={16} className="text-green-400" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-white font-semibold text-sm truncate">{e.title}</p>
                    <p className="text-gray-500 text-xs truncate">{e.event_date || "—"}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ─── QR Scanner Modal ─── */}
      {showScanner && (
          <div className="fixed inset-0 z-[200] flex flex-col bg-black">
            <div className="flex items-center justify-between px-4 py-3 bg-black/90 border-b border-white/10 flex-shrink-0">
              <div className="flex items-center gap-2 min-w-0">
              <Camera size={18} className="text-green-400 flex-shrink-0" />
              <div className="min-w-0">
                <span className="text-white font-semibold text-sm block">Scansiona QR</span>
                {scanEventId && (
                  <span className="text-green-400/70 text-[10px] block truncate">
                    {events.find(e => e.id === scanEventId)?.title || "Evento"}
                  </span>
                )}
              </div>
            </div>
            <button onClick={closeScanner} className="p-2 rounded-full bg-white/10 text-white hover:bg-white/20 transition-all active:scale-95">
              <X size={18} />
            </button>
          </div>
          {liveCounts && (
            <div className="flex items-center justify-center gap-4 px-4 py-2 bg-black/80 border-b border-white/10 flex-shrink-0 text-xs">
              <span className="flex items-center gap-1.5 text-blue-400"><Ticket size={12} /> Prenotazioni: <strong className="text-white">{liveCounts.reservations}</strong></span>
              <span className="flex items-center gap-1.5 text-purple-400"><IdCard size={12} /> Tessere: <strong className="text-white">{liveCounts.tessere}</strong></span>
              <span className="flex items-center gap-1.5 text-orange-400"><Plus size={12} /> Extra: <strong className="text-white">{liveCounts.extra}</strong></span>
            </div>
          )}
          <div className="relative flex-1 overflow-hidden bg-black flex items-center justify-center">
            <video ref={videoRef} className="w-full h-full object-cover" playsInline muted autoPlay />
            <canvas ref={canvasRef} className="hidden" />
            {!scanSuccess && !scanError && !scanLoading && !cardScanResult && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="relative w-64 h-64 sm:w-72 sm:h-72">
                  <div className="absolute top-0 left-0 w-10 h-10 border-green-400" style={{ borderTopWidth: 3, borderLeftWidth: 3, borderTopStyle: "solid", borderLeftStyle: "solid", borderRadius: "8px 0 0 0" }} />
                  <div className="absolute top-0 right-0 w-10 h-10 border-green-400" style={{ borderTopWidth: 3, borderRightWidth: 3, borderTopStyle: "solid", borderRightStyle: "solid", borderRadius: "0 8px 0 0" }} />
                  <div className="absolute bottom-0 left-0 w-10 h-10 border-green-400" style={{ borderBottomWidth: 3, borderLeftWidth: 3, borderBottomStyle: "solid", borderLeftStyle: "solid", borderRadius: "0 0 0 8px" }} />
                  <div className="absolute bottom-0 right-0 w-10 h-10 border-green-400" style={{ borderBottomWidth: 3, borderRightWidth: 3, borderBottomStyle: "solid", borderRightStyle: "solid", borderRadius: "0 0 8px 0" }} />
                </div>
                <p className="absolute bottom-24 text-green-300 text-sm font-medium bg-black/50 px-4 py-2 rounded-full">Inquadra il codice QR</p>
                <div className="absolute bottom-8 pointer-events-auto flex items-center gap-3 bg-black/60 px-3 py-2 rounded-full shadow-lg">
                  <button
                    onClick={() => handleExtraEntry(-1)}
                    disabled={extraEntryLoading}
                    className="w-11 h-11 rounded-full bg-white/10 text-white flex items-center justify-center active:scale-95 transition-all disabled:opacity-40"
                  >
                    <Minus size={18} />
                  </button>
                  <span className="text-orange-400 text-xs font-semibold text-center leading-tight">
                    Extra<br />{liveCounts?.extra ?? 0}
                  </span>
                  <button
                    onClick={() => handleExtraEntry(1)}
                    disabled={extraEntryLoading}
                    className="w-11 h-11 rounded-full bg-orange-500 text-white flex items-center justify-center active:scale-95 transition-all disabled:opacity-40"
                  >
                    <Plus size={18} />
                  </button>
                </div>
              </div>
            )}
            {scanLoading && (
              <div className="absolute inset-0 bg-black/70 flex items-center justify-center">
                <div className="w-14 h-14 border-4 border-green-400 border-t-transparent rounded-full animate-spin" />
              </div>
            )}
            {/* Scan info card — awaiting confirm */}
            {scanResult && !scanSuccess && !scanLoading && (
              <div className="absolute inset-0 bg-black/85 flex items-center justify-center p-6">
                <div className="bg-[#0a0a12] border border-blue-500/40 rounded-2xl p-6 w-full max-w-sm">
                  <div className="flex items-center gap-3 mb-5">
                    <div className={`w-12 h-12 rounded-full flex items-center justify-center flex-shrink-0 ${scanResult.isGroup ? "bg-pink-500/20" : "bg-blue-500/20"}`}>
                      <Users size={24} className={scanResult.isGroup ? "text-pink-400" : "text-blue-400"} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-base font-bold text-white truncate">{scanResult.isGroup ? `👥 ${scanResult.groupLabel}` : scanResult.name}</h3>
                      {scanResult.isGroup ? (
                        <p className="text-xs text-pink-400 truncate font-semibold">
                          Entrata {(scanResult.groupCount ?? 0) + 1}{scanResult.groupMax !== null && scanResult.groupMax !== undefined ? ` / ${scanResult.groupMax}` : ""}
                        </p>
                      ) : (
                        <p className="text-xs text-gray-400 truncate">{scanResult.email}</p>
                      )}
                    </div>
                  </div>
                  {/* User type badge */}
                  {scanResult.userType && (
                    <div className="mb-3">
                      <span className={`inline-block px-2.5 py-1 rounded-full text-xs font-semibold ${
                        scanResult.userType === "ERASMUS" ? "bg-green-500/15 text-green-400 border border-green-500/30" :
                        scanResult.userType === "UNIVERSITARIO" ? "bg-blue-500/15 text-blue-400 border border-blue-500/30" :
                        scanResult.userType === "TURISTA" ? "bg-yellow-500/15 text-yellow-400 border border-yellow-500/30" :
                        "bg-purple-500/15 text-purple-400 border border-purple-500/30"
                      }`}>{scanResult.userType}</span>
                    </div>
                  )}
                  {!scanResult.isGroup && (
                    <div className="bg-white/5 rounded-xl p-3 mb-5 space-y-1.5">
                      <div className="flex items-center gap-2 text-sm">
                        <Calendar size={14} className="text-blue-400 flex-shrink-0" />
                        <span className="text-white font-medium truncate">{scanResult.event}</span>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-gray-500">
                        <Ticket size={12} className="flex-shrink-0" />
                        <span className="font-mono">{scanResult.code}</span>
                      </div>
                    </div>
                  )}
                  {scanResult.isGroup && <div className="mb-5" />}
                  {scanPrize && (
                    <div className="mb-4">
                      <button
                        onClick={() => setShowScanPrize((v) => !v)}
                        className="w-full flex items-center justify-between gap-2 p-3 rounded-xl bg-pink-500/10 border border-pink-500/30 text-left"
                      >
                        <span className="flex items-center gap-2 text-sm font-semibold text-pink-300">🎁 Ha vinto un premio!</span>
                        <ChevronRight size={14} className={`text-pink-400 transition-transform flex-shrink-0 ${showScanPrize ? "rotate-90" : ""}`} />
                      </button>
                      {showScanPrize && (
                        <div className="mt-2 p-3 rounded-xl bg-white/5 border border-white/10 space-y-2">
                          {scanPrize.photo_url && (
                            <Image src={scanPrize.photo_url} alt="" width={300} height={160} className="w-full h-28 rounded-lg object-cover" />
                          )}
                          <p className="text-sm text-pink-200">{scanPrize.description}</p>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="flex gap-3">
                    <button
                      onClick={() => { setScanResult(null); lastScannedRef.current = null; startScanner(); }}
                      className="flex-1 py-3 rounded-xl bg-white/5 text-gray-400 font-semibold hover:bg-white/10 transition-all active:scale-95 text-sm"
                    >
                      Annulla
                    </button>
                    <button
                      onClick={handleConfirmEntry}
                      disabled={scanConfirming}
                      className="flex-1 py-3 rounded-xl bg-green-600 text-white font-bold hover:bg-green-500 transition-all active:scale-95 text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {scanConfirming
                        ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        : <CheckCircle size={16} />
                      }
                      {"Conferma Entrata"}
                    </button>
                  </div>
                </div>
              </div>
            )}
            {/* Success screen after confirming */}
            {scanSuccess && scanResult && (
              <div className="absolute inset-0 bg-black/85 flex items-center justify-center p-6">
                <div className="bg-[#0a0a12] border border-green-500/40 rounded-2xl p-6 w-full max-w-sm text-center">
                  <div className="w-16 h-16 rounded-full bg-green-500/20 flex items-center justify-center mx-auto mb-4">
                    <CheckCircle size={36} className="text-green-400" />
                  </div>
                  <h3 className="text-xl font-bold mb-3 text-green-400">
                    ✅ Accesso Consentito
                  </h3>
                  {scanResult.isGroup ? (
                    <>
                      <p className="text-white font-bold text-lg mb-0.5">👥 {scanResult.groupLabel}</p>
                      <p className="text-pink-400 text-sm font-semibold mb-6">
                        {scanResult.groupCount}{scanResult.groupMax !== null && scanResult.groupMax !== undefined ? ` / ${scanResult.groupMax}` : ""} entrate
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-white font-bold text-lg mb-0.5">{scanResult.name}</p>
                      <p className="text-gray-400 text-sm mb-1">{scanResult.email}</p>
                      {scanResult.userType && (
                        <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold mb-1 ${
                          scanResult.userType === "ERASMUS" ? "bg-green-500/15 text-green-400" :
                          scanResult.userType === "UNIVERSITARIO" ? "bg-blue-500/15 text-blue-400" :
                          scanResult.userType === "TURISTA" ? "bg-yellow-500/15 text-yellow-400" :
                          "bg-purple-500/15 text-purple-400"
                        }`}>{scanResult.userType}</span>
                      )}
                      <p className="text-blue-400 text-sm font-medium mt-1">{scanResult.event}</p>
                      <p className="text-gray-600 text-xs font-mono mb-6">{scanResult.code}</p>
                    </>
                  )}
                  {scanPrize && (
                    <div className="mb-4 text-left">
                      <button
                        onClick={() => setShowScanPrize((v) => !v)}
                        className="w-full flex items-center justify-between gap-2 p-3 rounded-xl bg-pink-500/10 border border-pink-500/30"
                      >
                        <span className="flex items-center gap-2 text-sm font-semibold text-pink-300">🎁 Ha vinto un premio!</span>
                        <ChevronRight size={14} className={`text-pink-400 transition-transform flex-shrink-0 ${showScanPrize ? "rotate-90" : ""}`} />
                      </button>
                      {showScanPrize && (
                        <div className="mt-2 p-3 rounded-xl bg-white/5 border border-white/10 space-y-2">
                          {scanPrize.photo_url && (
                            <Image src={scanPrize.photo_url} alt="" width={300} height={160} className="w-full h-28 rounded-lg object-cover" />
                          )}
                          <p className="text-sm text-pink-200">{scanPrize.description}</p>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="flex gap-3">
                    <button onClick={() => { setScanSuccess(false); setScanResult(null); setScanError(null); lastScannedRef.current = null; startScanner(); }} className="flex-1 py-3 rounded-xl bg-green-500/20 text-green-400 font-semibold hover:bg-green-500/30 transition-all active:scale-95 text-sm">Scansiona ancora</button>
                    <button onClick={closeScanner} className="flex-1 py-3 rounded-xl bg-white/5 text-gray-300 font-semibold hover:bg-white/10 transition-all active:scale-95 text-sm">Chiudi</button>
                  </div>
                </div>
              </div>
            )}
            {/* Tessera cliente scansionata — già registrata, nessuna conferma da premere */}
            {cardScanResult && !scanLoading && (
              <div className="absolute inset-0 bg-black/90 flex items-center justify-center p-6">
                <div className="max-w-xs w-full text-center space-y-3">
                  <div className="relative w-32 h-32 mx-auto">
                    {cardScanResult.photo_url ? (
                      <Image src={cardScanResult.photo_url} alt="" width={128} height={128} className="w-32 h-32 rounded-full object-cover border-4 border-white/20" />
                    ) : (
                      <div className={`w-32 h-32 rounded-full flex items-center justify-center ${cardScanResult.logged ? "bg-green-500/15 border-4 border-green-500/40" : "bg-yellow-500/15 border-4 border-yellow-500/40"}`}>
                        <IdCard size={48} className={cardScanResult.logged ? "text-green-400" : "text-yellow-400"} />
                      </div>
                    )}
                  </div>
                  <h1 className="text-xl font-bold text-white">{cardScanResult.full_name}</h1>
                  {decodeIdType(cardScanResult.id_type).label !== "—" && (
                    <span className="inline-block px-3 py-1 rounded-full text-xs font-bold uppercase bg-blue-500/15 text-blue-300 border border-blue-500/25">
                      {decodeIdType(cardScanResult.id_type).label}
                    </span>
                  )}
                  <p className={`text-sm font-medium ${cardScanResult.logged ? "text-green-400" : "text-yellow-400"}`}>
                    {cardScanResult.logged ? "✅ Tessera — Ingresso registrato!" : "⚠️ Tessera già entrata in questo evento"}
                  </p>
                  <p className="text-gray-400 text-sm">Ingressi totali: <span className="text-white font-bold">{cardScanResult.visit_count}</span></p>
                  {cardScanResult.activated === false && (
                    <p className="text-sm font-semibold text-orange-400 bg-orange-500/10 border border-orange-500/30 rounded-xl py-2 px-3">
                      ⚠️ Tessera non attivata per questo evento
                    </p>
                  )}
                  {scanPrize && (
                    <div className="text-left">
                      <button
                        onClick={() => setShowScanPrize((v) => !v)}
                        className="w-full flex items-center justify-between gap-2 p-3 rounded-xl bg-pink-500/10 border border-pink-500/30"
                      >
                        <span className="flex items-center gap-2 text-sm font-semibold text-pink-300">🎁 Ha vinto un premio!</span>
                        <ChevronRight size={14} className={`text-pink-400 transition-transform flex-shrink-0 ${showScanPrize ? "rotate-90" : ""}`} />
                      </button>
                      {showScanPrize && (
                        <div className="mt-2 p-3 rounded-xl bg-white/5 border border-white/10 space-y-2">
                          {scanPrize.photo_url && (
                            <Image src={scanPrize.photo_url} alt="" width={300} height={160} className="w-full h-28 rounded-lg object-cover" />
                          )}
                          <p className="text-sm text-pink-200">{scanPrize.description}</p>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="flex gap-3 pt-2">
                    <button onClick={() => { setCardScanResult(null); lastScannedRef.current = null; startScanner(); }} className="flex-1 py-3 rounded-xl bg-green-500/20 text-green-400 font-semibold hover:bg-green-500/30 transition-all active:scale-95 text-sm">Scansiona ancora</button>
                    <button onClick={closeScanner} className="flex-1 py-3 rounded-xl bg-white/5 text-gray-300 font-semibold hover:bg-white/10 transition-all active:scale-95 text-sm">Chiudi</button>
                  </div>
                </div>
              </div>
            )}
            {scanError && !scanLoading && (
              <div className="absolute inset-0 bg-black/85 flex items-center justify-center p-6">
                <div className="bg-[#0a0a12] border border-red-500/40 rounded-2xl p-6 w-full max-w-sm text-center">
                  <div className="w-16 h-16 rounded-full bg-red-500/20 flex items-center justify-center mx-auto mb-4">
                    <XCircle size={36} className="text-red-400" />
                  </div>
                  <h3 className="text-xl font-bold text-red-400 mb-2">
                    {scanError === "Già utilizzato" ? "Già Utilizzato" : scanError === "Prenotazione cancellata" ? "Ticket Cancellato" : "Non Valido"}
                  </h3>
                  <p className="text-gray-400 text-sm mb-6">{scanError}</p>
                  <div className="flex gap-3">
                    <button onClick={() => { setScanError(null); lastScannedRef.current = null; startScanner(); }} className="flex-1 py-3 rounded-xl bg-red-500/10 text-red-400 font-semibold hover:bg-red-500/20 transition-all active:scale-95">Riprova</button>
                    <button onClick={closeScanner} className="flex-1 py-3 rounded-xl bg-white/5 text-gray-300 font-semibold hover:bg-white/10 transition-all active:scale-95">Chiudi</button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

    {/* ─── Statistics Modal ─── */}
    {statsEvent && (() => {
      // Los códigos VIP y los links RRPP comparten la tabla reservations pero
      // no son clientes reales — se excluyen igual que en la Panoramica.
      const evRes = reservations.filter(r =>
        r.events?.title === statsEvent.title &&
        r.user_email !== "__vip__" && !r.user_email?.startsWith("__link__")
      );
      const total = evRes.length;
      const active = evRes.filter(r => r.status === "active").length;
      // Las ligadas a una tessera (card_id) ya se cuentan en "Entrate con tessera"
      // y en "Riservato e presente" — si entraran acá también, sumarían doble.
      const entered = evRes.filter(r => r.status === "used" && !r.card_id).length;
      const groupEntriesCount = evRes.filter(r => r.user_email === "__group__" && r.status !== "cancelled").length;
      const cancelled = evRes.filter(r => r.status === "cancelled").length;
      const totalGuests = evRes.reduce((s, r) => s + (r.guest_count || 1), 0);
      const enteredGuests = evRes.filter(r => r.status === "used" && !r.card_id).reduce((s, r) => s + (r.guest_count || 1), 0);
      const pct = total > 0 ? Math.round((entered / total) * 100) : 0;
      const fillRate = statsEvent.max_tickets ? Math.round((totalGuests / statsEvent.max_tickets) * 100) : null;

      // Che tipo di cliente ha riempito questo evento — incrocio per email
      // con gli utenti registrati, come nella tab Prenotazioni.
      const usersByEmail = new Map(users.map(u => [u.email.toLowerCase(), u]));
      const TYPE_META: Record<string, { label: string; color: string; bar: string }> = {
        ERASMUS: { label: "Erasmus", color: "text-green-400", bar: "bg-green-500" },
        UNIVERSITARIO: { label: "Universitario", color: "text-blue-400", bar: "bg-blue-500" },
        ALTRO: { label: "Altro", color: "text-purple-400", bar: "bg-purple-500" },
        TURISTA: { label: "Turista", color: "text-yellow-400", bar: "bg-yellow-500" },
        NONE: { label: "Non registrato", color: "text-gray-400", bar: "bg-gray-500" },
      };
      const typeBreakdown = (() => {
        const groups = new Map<string, typeof evRes>();
        for (const r of evRes) {
          const ru = usersByEmail.get(r.user_email?.toLowerCase() ?? "");
          const key = ru?.userType && TYPE_META[ru.userType] ? ru.userType : "NONE";
          groups.set(key, [...(groups.get(key) ?? []), r]);
        }
        return Array.from(groups.entries())
          .map(([key, list]) => ({ key, ...TYPE_META[key], list, count: list.length }))
          .sort((a, b) => b.count - a.count);
      })();
      const dominantType = typeBreakdown[0];
      const recommendation = total === 0 ? null :
        pct >= 70 ? { label: "🔥 Da ripetere", color: "bg-green-500/15 text-green-400 border-green-500/25" } :
        pct < 40 ? { label: "⚠️ Bassa affluenza", color: "bg-red-500/15 text-red-400 border-red-500/25" } :
        { label: "Nella media", color: "bg-yellow-500/15 text-yellow-400 border-yellow-500/25" };

      const statCards: { label: string; value: number; color: string; borderColor: string; list?: typeof evRes }[] = [
        { label: "Prenotazioni totali", value: total, color: "text-white", borderColor: "border-white/8", list: evRes },
        { label: "Persone totali", value: totalGuests, color: "text-blue-400", borderColor: "border-blue-500/20", list: evRes },
        { label: "Entrati", value: entered, color: "text-green-400", borderColor: "border-green-500/20", list: evRes.filter(r => r.status === "used" && !r.card_id) },
        { label: "Persone entrate", value: enteredGuests, color: "text-green-400", borderColor: "border-green-500/20", list: evRes.filter(r => r.status === "used" && !r.card_id) },
        { label: "In attesa", value: active, color: "text-yellow-400", borderColor: "border-yellow-500/20", list: evRes.filter(r => r.status === "active") },
        { label: "Cancellate", value: cancelled, color: "text-red-400", borderColor: "border-red-500/20", list: evRes.filter(r => r.status === "cancelled") },
      ];

      const drilldownTypeOf = (r: Reservation) => {
        const ru = usersByEmail.get(r.user_email?.toLowerCase() ?? "");
        return ru?.userType && TYPE_META[ru.userType] ? ru.userType : "NONE";
      };
      const fullDrilldownList = statsDrilldown?.list ?? [];
      const filteredDrilldownList = drilldownTypeFilter === "all"
        ? fullDrilldownList
        : fullDrilldownList.filter(r => drilldownTypeOf(r) === drilldownTypeFilter);

      const CARD_ACTIVITY_LABELS: Record<string, string> = {
        reserved_attended: "Riservato e presente",
        reserved_not_attended: "Riservato ma assente",
        attended_without_reservation: "Presente senza riserva",
        blocked: "Tessere bloccate per questo evento",
      };
      const cardActivityList = cardActivityOpen ? cardActivity?.[cardActivityOpen] ?? [] : [];

      return (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4" onClick={e => { if (e.target === e.currentTarget) { setStatsEvent(null); setStatsDrilldown(null); setDrilldownTypeFilter("all"); setTessereEntriesOpen(false); setPrizesEntriesOpen(false); setCardActivityOpen(null); } }}>
          <div className="w-full sm:max-w-md bg-[#0d0d1a] sm:rounded-2xl rounded-t-2xl border border-white/10 overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between p-4 border-b border-white/10 flex-shrink-0">
              <div className="flex items-center gap-2">
                {statsDrilldown || tessereEntriesOpen || prizesEntriesOpen || cardActivityOpen ? (
                  <button onClick={() => { setStatsDrilldown(null); setDrilldownTypeFilter("all"); setTessereEntriesOpen(false); setPrizesEntriesOpen(false); setCardActivityOpen(null); }} className="p-1.5 rounded-lg bg-white/5 text-gray-400 hover:text-white transition-all mr-1"><ChevronLeft size={15} /></button>
                ) : (
                  <BarChart2 size={16} className="text-purple-400" />
                )}
                <h3 className="font-bold text-white text-base">{tessereEntriesOpen ? "Entrate con tessera" : prizesEntriesOpen ? "Premi dati" : cardActivityOpen ? CARD_ACTIVITY_LABELS[cardActivityOpen] : statsDrilldown ? statsDrilldown.label : "Statistiche"}</h3>
              </div>
              <div className="flex items-center gap-2">
                {cardActivityOpen && cardActivityList.length > 0 && (
                  <button
                    onClick={() => {
                      const names = cardActivityList.map(e => e.full_name).filter(Boolean);
                      if (names.length === 0) { toast.error("Nessun nome da copiare"); return; }
                      navigator.clipboard.writeText(names.join("\n"))
                        .then(() => toast.success(`${names.length} nomi copiati!`))
                        .catch(() => toast.error("Errore durante la copia"));
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-600/20 text-blue-400 border border-blue-500/30 hover:bg-blue-600/30 transition-all active:scale-95"
                  >
                    <Copy size={12} /> Copia nomi
                  </button>
                )}
                {statsDrilldown && filteredDrilldownList.length > 0 && (
                  <button
                    onClick={() => {
                      const names = filteredDrilldownList.map(r => r.user_name).filter(Boolean);
                      if (names.length === 0) { toast.error("Nessun nome da copiare"); return; }
                      navigator.clipboard.writeText(names.join("\n"))
                        .then(() => toast.success(`${names.length} nomi copiati!`))
                        .catch(() => toast.error("Errore durante la copia"));
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-600/20 text-blue-400 border border-blue-500/30 hover:bg-blue-600/30 transition-all active:scale-95"
                  >
                    <Copy size={12} /> Copia nomi
                  </button>
                )}
                {tessereEntriesOpen && tessereEntries && tessereEntries.length > 0 && (
                  <button
                    onClick={() => {
                      const names = tessereEntries.map(e => e.full_name).filter(Boolean);
                      if (names.length === 0) { toast.error("Nessun nome da copiare"); return; }
                      navigator.clipboard.writeText(names.join("\n"))
                        .then(() => toast.success(`${names.length} nomi copiati!`))
                        .catch(() => toast.error("Errore durante la copia"));
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-600/20 text-blue-400 border border-blue-500/30 hover:bg-blue-600/30 transition-all active:scale-95"
                  >
                    <Copy size={12} /> Copia nomi
                  </button>
                )}
                <button onClick={() => { setStatsEvent(null); setStatsDrilldown(null); setDrilldownTypeFilter("all"); setTessereEntriesOpen(false); setPrizesEntriesOpen(false); setCardActivityOpen(null); }} className="p-2 rounded-lg bg-white/5 text-gray-400 hover:text-white transition-all"><X size={15} /></button>
              </div>
            </div>

            {cardActivityOpen ? (
              /* ── Tarjeta de socio: lista de la categoría elegida ── */
              <div className="overflow-y-auto flex-1 p-4 space-y-2">
                {cardActivityList.length === 0 ? (
                  <p className="text-center text-gray-500 py-8 text-sm">Nessun nome in questa categoria</p>
                ) : cardActivityList.map((e, i) => (
                  <div key={i} className="p-3 rounded-xl border bg-[#0a0a12] border-blue-500/15">
                    <p className="text-sm font-semibold text-white truncate">{e.full_name}</p>
                    {e.city && <p className="text-[11px] text-gray-400 truncate">{e.city}</p>}
                  </div>
                ))}
              </div>
            ) : tessereEntriesOpen ? (
              /* ── Tessera entries list ── */
              <div className="overflow-y-auto flex-1 p-4 space-y-2">
                {!tessereEntries ? (
                  <p className="text-center text-gray-500 py-8 text-sm">Caricamento...</p>
                ) : tessereEntries.length === 0 ? (
                  <p className="text-center text-gray-500 py-8 text-sm">Nessuna entrata con tessera</p>
                ) : tessereEntries.map((e, i) => (
                  <div key={i} className="p-3 rounded-xl border bg-[#0a0a12] border-pink-500/15">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-white truncate">{e.full_name}</p>
                        {e.city && <p className="text-[11px] text-gray-400 truncate">{e.city}</p>}
                      </div>
                      <span className="flex-shrink-0 text-[11px] text-gray-500 mt-0.5">
                        {new Date(e.scanned_at).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : prizesEntriesOpen ? (
              /* ── Premios dados para este evento ── */
              <div className="overflow-y-auto flex-1 p-4 space-y-2">
                {!statsPrizesList ? (
                  <p className="text-center text-gray-500 py-8 text-sm">Caricamento...</p>
                ) : statsPrizesList.length === 0 ? (
                  <p className="text-center text-gray-500 py-8 text-sm">Nessun premio dato per questo evento</p>
                ) : statsPrizesList.map((p) => {
                  const expired = p.expires_at && new Date(p.expires_at) < new Date();
                  return (
                  <div key={p.id} className="p-3 rounded-xl border bg-[#0a0a12] border-pink-500/15 flex items-center gap-3">
                    {p.photo_url && (
                      <Image src={p.photo_url} alt="" width={44} height={44} className="w-11 h-11 rounded-lg object-cover flex-shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-white truncate">{p.email}</p>
                      <p className="text-[11px] text-pink-300 truncate">{p.description}</p>
                      <p className="text-[10px] text-gray-500">
                        {p.claimed_at ? "✅ Ritirato" : expired ? "⏰ Scaduto" : p.expires_at ? `Scade: ${new Date(p.expires_at).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Rome" })}` : ""}
                      </p>
                    </div>
                  </div>
                  );
                })}
              </div>
            ) : statsDrilldown ? (
              /* ── Detail list ── */
              <div className="overflow-y-auto flex-1 p-4 space-y-2">
                {fullDrilldownList.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pb-2 mb-1">
                    {[
                      { key: "all", label: "Tutti" },
                      { key: "ERASMUS", label: "Erasmus" },
                      { key: "UNIVERSITARIO", label: "Universitario" },
                      { key: "ALTRO", label: "Altro" },
                      { key: "TURISTA", label: "Turista" },
                      { key: "NONE", label: "Non registrato" },
                    ].map(({ key, label }) => (
                      <button
                        key={key}
                        onClick={() => setDrilldownTypeFilter(key)}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-medium transition-all ${
                          drilldownTypeFilter === key
                            ? "bg-blue-600/25 text-blue-400 border border-blue-500/40"
                            : "bg-white/5 text-gray-400 border border-white/10 hover:bg-white/10"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                {filteredDrilldownList.length === 0 ? (
                  <p className="text-center text-gray-500 py-8 text-sm">Nessuna prenotazione</p>
                ) : filteredDrilldownList.map((r) => {
                  const ru = usersByEmail.get(r.user_email?.toLowerCase() ?? "");
                  const typeKey = ru?.userType && TYPE_META[ru.userType] ? ru.userType : "NONE";
                  const typeInfo = TYPE_META[typeKey];
                  return (
                  <div key={r.id} className={`p-3 rounded-xl border ${r.status === "used" ? "bg-green-950/20 border-green-500/25" : r.status === "cancelled" ? "bg-white/3 border-white/8 opacity-60" : "bg-[#0a0a12] border-blue-500/15"}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-white truncate">{r.user_name}</p>
                        <p className="text-[11px] text-gray-400 truncate">{r.user_email}</p>
                        <div className="flex items-center gap-2 mt-1 flex-wrap">
                          <span className="text-[10px] text-gray-500 font-mono">{r.code}</span>
                          <span className="text-[10px] text-gray-500 flex items-center gap-0.5">
                            <Users size={9} className="inline" /> {r.guest_count} {r.guest_count === 1 ? "persona" : "persone"}
                          </span>
                          <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-medium bg-white/5 ${typeInfo.color}`}>
                            {typeInfo.label}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 flex-shrink-0">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${r.status === "used" ? "bg-green-500/15 text-green-400" : r.status === "cancelled" ? "bg-gray-500/10 text-gray-400" : "bg-blue-500/10 text-blue-400"}`}>
                          {r.status === "used" ? "Entrato" : r.status === "cancelled" ? "Cancellata" : "Attiva"}
                        </span>
                        {r.status !== "cancelled" && (
                          <button
                            onClick={async () => {
                              if (!confirm("Eliminare definitivamente questa prenotazione? Non si potrà più recuperare.")) return;
                              const res = await fetch(`/api/reservations/${r.id}`, { method: "DELETE" });
                              if (res.ok) {
                                toast.success("Prenotazione eliminata!");
                                setReservations(prev => prev.filter(x => x.id !== r.id));
                                setStatsDrilldown(prev => prev ? { ...prev, list: prev.list.filter(x => x.id !== r.id) } : prev);
                              } else {
                                const data = await res.json().catch(() => ({}));
                                toast.error(data.error || "Errore eliminazione");
                              }
                            }}
                            className="p-1 rounded-lg text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-all active:scale-95"
                            title="Elimina prenotazione"
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  );
                })}
              </div>
            ) : (
              /* ── Stats overview ── */
              <div className="p-4 space-y-4 overflow-y-auto flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-white mb-0.5">{statsEvent.title}</p>
                    {statsEvent.event_date_iso && <p className="text-xs text-gray-500">{new Date(statsEvent.event_date_iso).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" })}</p>}
                  </div>
                  {recommendation && (
                    <span className={`flex-shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${recommendation.color}`}>
                      {recommendation.label}
                    </span>
                  )}
                </div>
                <div className="p-3 rounded-xl bg-[#0a0a12] border border-white/8">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs text-gray-400">Entrati / Prenotazioni</p>
                    <p className="text-xs font-bold text-white">{entered} / {total} ({pct}%)</p>
                  </div>
                  <div className="w-full h-3 rounded-full bg-white/5 overflow-hidden">
                    <div className="h-full rounded-full bg-gradient-to-r from-purple-600 to-purple-400 transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                {entered > 0 && (
                  <button
                    onClick={() => setStatsDrilldown({ label: "Entrate con QR", list: evRes.filter(r => r.status === "used" && !r.card_id) })}
                    className="w-full flex items-center justify-between p-3 rounded-xl bg-[#0a0a12] border border-white/8 hover:brightness-125 transition-all active:scale-95"
                  >
                    <span className="text-xs text-gray-400 flex items-center gap-1.5"><Ticket size={13} className="text-purple-400" /> Entrate con QR</span>
                    <span className="flex items-center gap-1">
                      <span className="text-sm font-bold text-purple-400">{entered}</span>
                      <ChevronRight size={12} className="text-gray-600" />
                    </span>
                  </button>
                )}
                {statsTessereCount !== null && statsTessereCount > 0 && (
                  <button
                    onClick={() => {
                      setTessereEntriesOpen(true);
                      if (!tessereEntries) {
                        fetch(`/api/events/${statsEvent.id}/card-entries`)
                          .then((r) => r.json())
                          .then((d) => setTessereEntries(Array.isArray(d) ? d : []))
                          .catch(() => setTessereEntries([]));
                      }
                    }}
                    className="w-full flex items-center justify-between p-3 rounded-xl bg-[#0a0a12] border border-white/8 hover:brightness-125 transition-all active:scale-95"
                  >
                    <span className="text-xs text-gray-400 flex items-center gap-1.5"><IdCard size={13} className="text-pink-400" /> Entrate con tessera</span>
                    <span className="flex items-center gap-1">
                      <span className="text-sm font-bold text-pink-400">{statsTessereCount}</span>
                      <ChevronRight size={12} className="text-gray-600" />
                    </span>
                  </button>
                )}
                {(() => {
                  const ca = cardActivity || { reserved_attended: [], reserved_not_attended: [], attended_without_reservation: [], blocked: [] };
                  const CARD_ACTIVITY_META: Record<string, { label: string; color: string; bar: string }> = {
                    reserved_attended: { label: "Riservato e presente", color: "text-blue-400", bar: "bg-blue-500" },
                    reserved_not_attended: { label: "Riservato ma assente", color: "text-yellow-400", bar: "bg-yellow-500" },
                    attended_without_reservation: { label: "Presente senza riserva", color: "text-orange-400", bar: "bg-orange-500" },
                  };
                  const rows = (["reserved_attended", "reserved_not_attended", "attended_without_reservation"] as const)
                    .map((key) => ({ key, ...CARD_ACTIVITY_META[key], count: ca[key].length }));
                  const caTotal = rows.reduce((s, r) => s + r.count, 0);
                  const dominant = caTotal > 0 ? [...rows].sort((a, b) => b.count - a.count)[0] : null;
                  return (
                    <div className="p-3 rounded-xl bg-[#0a0a12] border border-white/8">
                      <div className="flex items-center justify-between mb-2.5">
                        <p className="text-xs text-gray-400 flex items-center gap-1.5"><IdCard size={13} className="text-blue-400" /> Tessera di socio</p>
                        {dominant && <p className="text-[11px] text-gray-500">Più presente: <span className={dominant.color}>{dominant.label}</span></p>}
                      </div>
                      <div className="space-y-2">
                        {rows.map((r) => (
                          <button
                            key={r.key}
                            onClick={() => r.count > 0 && setCardActivityOpen(r.key)}
                            className={`w-full text-left group ${r.count > 0 ? "" : "cursor-default"}`}
                          >
                            <div className="flex items-center justify-between mb-1">
                              <span className={`text-[11px] font-medium ${r.color}`}>{r.label}</span>
                              <span className="text-[11px] text-gray-500 group-hover:text-gray-300">{r.count}{caTotal > 0 ? ` · ${Math.round((r.count / caTotal) * 100)}%` : ""}</span>
                            </div>
                            <div className="w-full h-2 rounded-full bg-white/5 overflow-hidden">
                              <div className={`h-full rounded-full ${r.bar} transition-all`} style={{ width: `${caTotal > 0 ? (r.count / caTotal) * 100 : 0}%` }} />
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
                {cardActivity && cardActivity.blocked.length > 0 && (
                  <button
                    onClick={() => setCardActivityOpen("blocked")}
                    className="w-full flex items-center justify-between p-3 rounded-xl bg-[#0a0a12] border border-red-500/20 hover:brightness-125 transition-all active:scale-95"
                  >
                    <span className="text-xs text-gray-400 flex items-center gap-1.5"><Ban size={13} className="text-red-400" /> Tessere bloccate per questo evento</span>
                    <span className="flex items-center gap-1">
                      <span className="text-sm font-bold text-red-400">{cardActivity.blocked.length}</span>
                      <ChevronRight size={12} className="text-gray-600" />
                    </span>
                  </button>
                )}
                {groupEntriesCount > 0 && (
                  <div className="flex items-center justify-between p-3 rounded-xl bg-[#0a0a12] border border-white/8">
                    <span className="text-xs text-gray-400 flex items-center gap-1.5"><Users size={13} className="text-pink-400" /> Entrate con Codice Gruppo</span>
                    <span className="text-sm font-bold text-pink-400">{groupEntriesCount}</span>
                  </div>
                )}
                {statsExtraCount !== null && statsExtraCount > 0 && (
                  <div className="flex items-center justify-between p-3 rounded-xl bg-[#0a0a12] border border-white/8">
                    <span className="text-xs text-gray-400 flex items-center gap-1.5"><Plus size={13} className="text-orange-400" /> Entrate extra (senza prenotazione)</span>
                    <span className="text-sm font-bold text-orange-400">{statsExtraCount}</span>
                  </div>
                )}
                {statsPrizesCount !== null && statsPrizesCount > 0 && (
                  <button
                    onClick={() => {
                      setPrizesEntriesOpen(true);
                      if (!statsPrizesList) {
                        fetch(`/api/admin/prizes?event_id=${statsEvent.id}`)
                          .then((r) => r.json())
                          .then((d) => setStatsPrizesList(Array.isArray(d) ? d : []))
                          .catch(() => setStatsPrizesList([]));
                      }
                    }}
                    className="w-full flex items-center justify-between p-3 rounded-xl bg-[#0a0a12] border border-white/8 hover:brightness-125 transition-all active:scale-95"
                  >
                    <span className="text-xs text-gray-400 flex items-center gap-1.5"><Gift size={13} className="text-pink-400" /> Premi dati</span>
                    <span className="flex items-center gap-1">
                      <span className="text-sm font-bold text-pink-400">{statsPrizesCount}</span>
                      <ChevronRight size={12} className="text-gray-600" />
                    </span>
                  </button>
                )}
                {fillRate !== null && (
                  <div className="p-3 rounded-xl bg-[#0a0a12] border border-white/8">
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-xs text-gray-400">Riempimento (persone / capienza)</p>
                      <p className="text-xs font-bold text-white">{totalGuests} / {statsEvent.max_tickets} ({fillRate}%)</p>
                    </div>
                    <div className="w-full h-3 rounded-full bg-white/5 overflow-hidden">
                      <div className="h-full rounded-full bg-gradient-to-r from-blue-600 to-blue-400 transition-all" style={{ width: `${Math.min(fillRate, 100)}%` }} />
                    </div>
                  </div>
                )}
                {typeBreakdown.length > 0 && (
                  <div className="p-3 rounded-xl bg-[#0a0a12] border border-white/8">
                    <div className="flex items-center justify-between mb-2.5">
                      <p className="text-xs text-gray-400">Tipo di cliente</p>
                      {dominantType && <p className="text-[11px] text-gray-500">Più presente: <span className={dominantType.color}>{dominantType.label}</span></p>}
                    </div>
                    <div className="space-y-2">
                      {typeBreakdown.map((t) => (
                        <button
                          key={t.key}
                          onClick={() => setStatsDrilldown({ label: t.label, list: t.list })}
                          className="w-full text-left group"
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className={`text-[11px] font-medium ${t.color}`}>{t.label}</span>
                            <span className="text-[11px] text-gray-500 group-hover:text-gray-300">{t.count} · {Math.round((t.count / total) * 100)}%</span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-white/5 overflow-hidden">
                            <div className={`h-full rounded-full ${t.bar} transition-all`} style={{ width: `${(t.count / total) * 100}%` }} />
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  {statCards.map(({ label, value, color, borderColor, list }) => (
                    <button
                      key={label}
                      onClick={() => list && list.length > 0 && setStatsDrilldown({ label, list })}
                      className={`p-3 rounded-xl bg-[#0a0a12] border ${borderColor} text-left transition-all active:scale-95 ${list && list.length > 0 ? "hover:brightness-125 cursor-pointer" : "cursor-default"}`}
                    >
                      <div className="flex items-center justify-between">
                        <p className={`text-lg font-bold ${color}`}>{value}</p>
                        {list && list.length > 0 && <ChevronRight size={12} className="text-gray-600" />}
                      </div>
                      <p className="text-[10px] text-gray-500 mt-0.5">{label}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      );
    })()}

    {/* ─── Quién reservó/entró con un Link Personalizzato ─── */}
    {linkDrilldown && (
      <div
        className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4"
        onClick={() => setLinkDrilldown(null)}
      >
        <div
          className="w-full sm:max-w-md bg-[#0d0d1a] sm:rounded-2xl rounded-t-2xl border border-white/10 overflow-hidden max-h-[90vh] flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between p-4 border-b border-white/10 flex-shrink-0">
            <div className="min-w-0">
              <h3 className="font-bold text-white text-base truncate">{linkDrilldown.name}</h3>
              <p className="text-xs text-gray-500 truncate">{linkDrilldown.eventTitle}</p>
            </div>
            <button onClick={() => setLinkDrilldown(null)} className="p-2 rounded-lg bg-white/5 text-gray-400 hover:text-white transition-all flex-shrink-0"><X size={15} /></button>
          </div>
          <div className="overflow-y-auto flex-1 p-4 space-y-2">
            {linkDrilldown.list.map((r) => (
              <div key={r.id} className={`p-3 rounded-xl border bg-[#0a0a12] ${r.status === "used" ? "border-green-500/25" : r.status === "cancelled" ? "border-white/5 opacity-50" : "border-blue-500/15"}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white truncate">{r.user_name.replace(/\s*\[(ref|tipo):[^\]]+\]/g, "").trim() || "—"}</p>
                    <p className="text-[11px] text-gray-500 truncate">{r.user_email} · {r.guest_count} {r.guest_count === 1 ? "persona" : "persone"}</p>
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${r.status === "used" ? "bg-green-500/15 text-green-400" : r.status === "cancelled" ? "bg-gray-500/10 text-gray-400" : "bg-blue-500/10 text-blue-400"}`}>
                      {r.status === "used" ? "Entrato" : r.status === "cancelled" ? "Cancellata" : "Attiva"}
                    </span>
                    {r.status !== "cancelled" && (
                      <button
                        onClick={async () => {
                          if (!confirm("Eliminare definitivamente questa prenotazione? Non si potrà più recuperare.")) return;
                          const res = await fetch(`/api/reservations/${r.id}`, { method: "DELETE" });
                          if (res.ok) {
                            toast.success("Prenotazione eliminata!");
                            setReservations(prev => prev.filter(x => x.id !== r.id));
                            setLinkDrilldown(prev => prev ? { ...prev, list: prev.list.filter(x => x.id !== r.id) } : prev);
                          } else {
                            const data = await res.json().catch(() => ({}));
                            toast.error(data.error || "Errore eliminazione");
                          }
                        }}
                        className="p-1 rounded-lg text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-all active:scale-95"
                        title="Elimina prenotazione"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    )}

    {/* ─── Tessera rapida — vista desde Prenotazioni/Utenti ─── */}
    {viewingCard && (
      <div
        className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
        onClick={() => setViewingCard(null)}
      >
        <div
          className="w-full max-w-sm rounded-2xl bg-[#0a0a12] border border-pink-500/20 p-5 space-y-3"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-base font-bold text-white flex items-center gap-2"><IdCard size={18} className="text-pink-400" /> Tessera</h3>
            <button onClick={() => setViewingCard(null)} className="p-1.5 rounded-full bg-white/5 text-gray-400 hover:text-white transition-all"><X size={16} /></button>
          </div>
          <div className="space-y-2 text-sm">
            <p className="text-white font-semibold text-base truncate">{viewingCard.full_name}</p>
            {viewingCard.card_number != null && (
              <p className="text-gray-400 text-xs flex items-center gap-1.5"><Hash size={12} />Nº{String(viewingCard.card_number).padStart(4, "0")}</p>
            )}
            {viewingCard.email && (
              <p className="text-gray-300 flex items-center gap-1.5 min-w-0"><Mail size={13} className="flex-shrink-0 text-gray-500" /><span className="truncate">{viewingCard.email}</span></p>
            )}
            {viewingCard.phone && (
              <p className="text-gray-300 flex items-center gap-1.5"><Phone size={13} className="flex-shrink-0 text-gray-500" />{viewingCard.phone}</p>
            )}
            {viewingCard.id_type && (
              <p className="text-gray-300 flex items-center gap-1.5"><IdCard size={13} className="flex-shrink-0 text-gray-500" />{decodeIdType(viewingCard.id_type).label}{viewingCard.id_number ? `: ${viewingCard.id_number}` : ""}</p>
            )}
            {(viewingCard.city || viewingCard.country) && (
              <p className="text-gray-300 flex items-center gap-1.5"><MapPin size={13} className="flex-shrink-0 text-gray-500" />{[viewingCard.city, viewingCard.country].filter(Boolean).join(", ")}</p>
            )}
            {viewingCard.birth_date && (
              <p className="text-gray-300 flex items-center gap-1.5"><Calendar size={13} className="flex-shrink-0 text-gray-500" />Nato/a il {new Date(viewingCard.birth_date).toLocaleDateString("it-IT")}</p>
            )}
          </div>
          {viewingCard.photo_url ? (
            <Image src={viewingCard.photo_url} alt={viewingCard.full_name} width={140} height={140} className="w-[140px] h-[140px] mx-auto rounded-xl object-cover border border-white/10" />
          ) : (
            <div className="w-[140px] h-[140px] mx-auto rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-3xl font-bold text-pink-400">
              {viewingCard.full_name?.[0]?.toUpperCase() ?? "?"}
            </div>
          )}
          {typeof viewingCard.visit_count === "number" && (
            <p className="text-pink-400 font-medium pt-1 border-t border-white/10 text-sm">{viewingCard.visit_count} {viewingCard.visit_count === 1 ? "ingresso" : "ingressi"} con tessera</p>
          )}
        </div>
      </div>
    )}
    </div>
    );
  }
