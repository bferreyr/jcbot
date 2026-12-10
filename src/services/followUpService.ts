import cron from "node-cron";
import { PrismaClient } from "@prisma/client";
import { WhatsappService } from "./whatsappService";
import { ConversationService } from "./conversationService";
import { SSEService } from "./sseService";

const prisma = new PrismaClient();
const TIMEZONE = "America/Argentina/Buenos_Aires";
// Argentina no usa horario de verano: UTC-3 fijo.
const AR_OFFSET_HOURS = -3;

// Ventana de envío (hora Argentina): lunes a sábado de 10 a 19 hs.
const SEND_HOUR_FROM = 10;
const SEND_HOUR_TO = 19;

// Si al cargar una entrega el envío ya debería haber salido hace más de esto, no se manda.
const STALE_LIMIT_MS = 2 * 24 * 60 * 60 * 1000;
// Durante cuántos días después de un envío una respuesta del cliente se toma como respuesta al seguimiento.
const RESPONSE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
// Ventana de servicio de WhatsApp: dentro de este plazo se puede mandar texto libre.
const WA_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

export type FollowUpType = "VENTA" | "REPARACION";

interface StepDef {
  key: string;
  days: number;
  envVar: string;
  // Texto equivalente a la plantilla de Meta. {{1}} = nombre, {{2}} = equipo/producto.
  text: string;
}

export const FOLLOW_UP_PLAN: Record<FollowUpType, StepDef[]> = {
  REPARACION: [
    {
      key: "REPARACION_3",
      days: 3,
      envVar: "FOLLOWUP_TEMPLATE_REPARACION_3",
      text: "¡Hola {{1}}! Te escribimos para saber cómo anda tu {{2}} después de la reparación. ¿Quedó todo funcionando bien? Si notás cualquier detalle, respondé este mensaje y te ayudamos.",
    },
    {
      key: "REPARACION_30",
      days: 30,
      envVar: "FOLLOWUP_TEMPLATE_REPARACION_30",
      text: "¡Hola {{1}}! Pasó un mes desde la reparación de tu {{2}}. ¿Sigue funcionando todo bien? Si tenés algún inconveniente, respondé este mensaje y lo vemos.",
    },
  ],
  VENTA: [
    {
      key: "VENTA_7",
      days: 7,
      envVar: "FOLLOWUP_TEMPLATE_VENTA_7",
      text: "¡Hola {{1}}! ¿Cómo te está yendo con tu {{2}}? Queremos saber si estás conforme con tu compra. Si tenés alguna duda o problema, respondé este mensaje y te ayudamos.",
    },
  ],
};

const ALL_STEPS: StepDef[] = [...FOLLOW_UP_PLAN.REPARACION, ...FOLLOW_UP_PLAN.VENTA];

function stepDef(key: string): StepDef | undefined {
  return ALL_STEPS.find((s) => s.key === key);
}

function templateLanguage(): string {
  return process.env.FOLLOWUP_TEMPLATE_LANG || "es_AR";
}

function renderText(text: string, name: string, item: string): string {
  return text.replace("{{1}}", name).replace("{{2}}", item);
}

/** Hora y día de la semana actuales en Argentina. */
function argentinaNow(): { hour: number; weekday: number } {
  const d = new Date(Date.now() + AR_OFFSET_HOURS * 3600 * 1000);
  return { hour: d.getUTCHours(), weekday: d.getUTCDay() };
}

/**
 * Normaliza un teléfono argentino al formato que usa WhatsApp (549 + área + número).
 * Acepta "+54 9 11 2345-6789", "011 2345-6789", "1123456789", etc.
 * Devuelve null si no parece un número válido.
 */
export function normalizePhone(raw: string): string | null {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("549") && d.length === 13) return d;
  if (d.startsWith("54") && d.length === 12) return "549" + d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) return "549" + d;
  // Otros países: se deja tal cual si tiene un largo razonable.
  if (d.length >= 11 && d.length <= 15 && !d.startsWith("54")) return d;
  return null;
}

/**
 * Interpreta una fecha "YYYY-MM-DD" o "DD/MM/YYYY" (también con guiones) como día argentino.
 * Devuelve el mediodía de ese día en hora Argentina, o null si no es válida.
 */
export function parseDeliveryDate(raw: string): Date | null {
  const s = String(raw || "").trim();
  let y: number, m: number, d: number;
  let match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) {
    y = +match[1]; m = +match[2]; d = +match[3];
  } else {
    match = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
    if (!match) return null;
    d = +match[1]; m = +match[2]; y = +match[3];
    if (y < 100) y += 2000;
  }
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d, 12 - AR_OFFSET_HOURS, 0, 0));
  if (date.getUTCDate() !== d) return null; // ej. 31/02
  return date;
}

/** Día de entrega + N días, a las 10:00 hora Argentina. Si cae domingo pasa al lunes. */
function computeSchedule(deliveredAt: Date, days: number): Date {
  const ar = new Date(deliveredAt.getTime() + AR_OFFSET_HOURS * 3600 * 1000);
  const target = new Date(Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth(), ar.getUTCDate() + days, SEND_HOUR_FROM - AR_OFFSET_HOURS, 0, 0));
  const weekday = new Date(target.getTime() + AR_OFFSET_HOURS * 3600 * 1000).getUTCDay();
  if (weekday === 0) target.setUTCDate(target.getUTCDate() + 1);
  return target;
}

export interface FollowUpInput {
  phone: string;
  name?: string;
  type: string;
  item: string;
  notes?: string;
  deliveredAt: string;
  createdBy?: string;
}

export class FollowUpService {
  private static tablesEnsured = false;
  private static running = false;

  static async ensureTables(): Promise<void> {
    if (this.tablesEnsured) return;
    try {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "FollowUp" (
          "id" TEXT NOT NULL,
          "userId" TEXT NOT NULL,
          "type" TEXT NOT NULL,
          "item" TEXT NOT NULL,
          "notes" TEXT,
          "deliveredAt" TIMESTAMP(3) NOT NULL,
          "status" TEXT NOT NULL DEFAULT 'ACTIVO',
          "lastResponse" TEXT,
          "respondedAt" TIMESTAMP(3),
          "createdBy" TEXT,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "FollowUp_pkey" PRIMARY KEY ("id"),
          CONSTRAINT "FollowUp_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
        );
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "FollowUpStep" (
          "id" TEXT NOT NULL,
          "followUpId" TEXT NOT NULL,
          "stepKey" TEXT NOT NULL,
          "dayOffset" INTEGER NOT NULL,
          "scheduledAt" TIMESTAMP(3) NOT NULL,
          "status" TEXT NOT NULL DEFAULT 'PENDIENTE',
          "sentAt" TIMESTAMP(3),
          "error" TEXT,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "FollowUpStep_pkey" PRIMARY KEY ("id"),
          CONSTRAINT "FollowUpStep_followUpId_fkey" FOREIGN KEY ("followUpId") REFERENCES "FollowUp"("id") ON DELETE CASCADE ON UPDATE CASCADE
        );
      `);
      this.tablesEnsured = true;
    } catch (error) {
      console.error("Error creando tablas de seguimiento:", error);
    }
  }

  static start() {
    console.log("Iniciando servicio de seguimiento post venta / post reparación...");
    this.ensureTables();
    // Revisa cada 15 minutos si hay seguimientos para enviar.
    cron.schedule(
      "*/15 * * * *",
      async () => {
        await this.processDue();
      },
      { timezone: TIMEZONE }
    );
  }

  /** Qué plantillas están configuradas en el .env (para mostrarlo en el panel). */
  static getConfig() {
    return {
      language: templateLanguage(),
      sendWindow: `Lunes a sábado de ${SEND_HOUR_FROM} a ${SEND_HOUR_TO} hs`,
      steps: ALL_STEPS.map((s) => ({
        key: s.key,
        days: s.days,
        envVar: s.envVar,
        template: process.env[s.envVar] || null,
        text: s.text,
      })),
    };
  }

  /** Crea un seguimiento y programa sus envíos. */
  static async create(input: FollowUpInput): Promise<{ ok: boolean; id?: string; duplicate?: boolean; error?: string }> {
    await this.ensureTables();

    const type = String(input.type || "").trim().toUpperCase().replace("Ó", "O");
    const normalizedType: FollowUpType | null =
      type.startsWith("REPARA") ? "REPARACION" : type.startsWith("VENTA") ? "VENTA" : null;
    if (!normalizedType) return { ok: false, error: "Tipo inválido (usar Venta o Reparación)" };

    const phone = normalizePhone(input.phone);
    if (!phone) return { ok: false, error: `Teléfono inválido: "${input.phone}"` };

    const item = String(input.item || "").trim();
    if (!item) return { ok: false, error: "Falta el equipo o producto" };

    const deliveredAt = parseDeliveryDate(input.deliveredAt);
    if (!deliveredAt) return { ok: false, error: `Fecha inválida: "${input.deliveredAt}"` };

    const name = String(input.name || "").trim() || undefined;
    const user = await ConversationService.getUser(phone, name);

    // Evitar duplicados (misma persona, tipo, equipo y día de entrega).
    const existing = await prisma.followUp.findFirst({
      where: { userId: user.id, type: normalizedType, item, deliveredAt },
    });
    if (existing) return { ok: true, id: existing.id, duplicate: true };

    const now = Date.now();
    const steps = FOLLOW_UP_PLAN[normalizedType].map((s) => {
      const scheduledAt = computeSchedule(deliveredAt, s.days);
      const stale = scheduledAt.getTime() < now - STALE_LIMIT_MS;
      return {
        stepKey: s.key,
        dayOffset: s.days,
        scheduledAt,
        status: stale ? "CANCELADO" : "PENDIENTE",
        error: stale ? "La fecha ya había pasado al cargar la entrega" : null,
      };
    });

    const followUp = await prisma.followUp.create({
      data: {
        userId: user.id,
        type: normalizedType,
        item,
        notes: input.notes ? String(input.notes).trim() || null : null,
        deliveredAt,
        createdBy: input.createdBy || null,
        steps: { create: steps },
      },
    });

    SSEService.notifyUpdate();
    return { ok: true, id: followUp.id };
  }

  static async list() {
    await this.ensureTables();
    return prisma.followUp.findMany({
      orderBy: { deliveredAt: "desc" },
      take: 500,
      include: {
        user: { select: { id: true, name: true, phone: true } },
        steps: { orderBy: { dayOffset: "asc" } },
      },
    });
  }

  static async setStatus(id: string, status: "CERRADO" | "CANCELADO" | "ACTIVO") {
    await prisma.followUp.update({ where: { id }, data: { status } });
    if (status === "CANCELADO") {
      await prisma.followUpStep.updateMany({
        where: { followUpId: id, status: "PENDIENTE" },
        data: { status: "CANCELADO", error: "Seguimiento cancelado desde el panel" },
      });
    }
  }

  /** Vuelve a poner en cola los envíos fallidos de un seguimiento. */
  static async retryFailed(id: string) {
    await prisma.followUpStep.updateMany({
      where: { followUpId: id, status: "FALLIDO" },
      data: { status: "PENDIENTE", error: null, scheduledAt: new Date() },
    });
  }

  static async remove(id: string) {
    await prisma.followUp.delete({ where: { id } });
  }

  /** Envía los seguimientos que ya vencieron, solo dentro del horario permitido. */
  static async processDue(force = false): Promise<number> {
    if (this.running) return 0;
    const { hour, weekday } = argentinaNow();
    if (!force && (weekday === 0 || hour < SEND_HOUR_FROM || hour >= SEND_HOUR_TO)) return 0;

    this.running = true;
    let sent = 0;
    try {
      await this.ensureTables();
      const due = await prisma.followUpStep.findMany({
        // Los seguimientos con un problema abierto esperan a que alguien lo marque como resuelto.
        where: {
          status: "PENDIENTE",
          scheduledAt: { lte: new Date() },
          followUp: { status: { not: "PROBLEMA" } },
        },
        include: { followUp: { include: { user: true } } },
        orderBy: { scheduledAt: "asc" },
        take: 50,
      });

      for (const step of due) {
        const fu = step.followUp;
        if (["CERRADO", "CANCELADO"].includes(fu.status)) {
          await prisma.followUpStep.update({
            where: { id: step.id },
            data: { status: "CANCELADO", error: `No se envió: seguimiento en estado ${fu.status}` },
          });
          continue;
        }

        const result = await this.deliverStep(step, fu, "Seguimiento automático");
        if (result.ok) sent++;
      }
      if (due.length > 0) SSEService.notifyUpdate();
    } catch (error) {
      console.error("Error procesando seguimientos:", error);
    } finally {
      this.running = false;
    }
    return sent;
  }

  /** Envía un paso (plantilla o texto libre) y registra el resultado. */
  private static async deliverStep(
    step: { id: string; stepKey: string },
    fu: { userId: string; item: string; user: { name: string | null; phone: string } },
    sentByName: string
  ): Promise<{ ok: boolean; error?: string }> {
    const def = stepDef(step.stepKey);
    if (!def) return { ok: false, error: `Paso desconocido: ${step.stepKey}` };

    const name = (fu.user.name || "").trim() || "cliente";
    const text = renderText(def.text, name, fu.item);
    const templateName = process.env[def.envVar];

    let result: { ok: boolean; error?: string };
    if (templateName) {
      result = await WhatsappService.sendTemplate(fu.user.phone, templateName, templateLanguage(), [name, fu.item]);
    } else if (await this.insideServiceWindow(fu.userId)) {
      // Sin plantilla solo se puede escribir si el cliente habló en las últimas 24 hs.
      await WhatsappService.sendMessage(fu.user.phone, text);
      result = { ok: true };
    } else {
      result = { ok: false, error: `Falta configurar la plantilla ${def.envVar} en el .env` };
    }

    if (result.ok) {
      await prisma.followUpStep.update({
        where: { id: step.id },
        data: { status: "ENVIADO", sentAt: new Date(), error: null },
      });
      await ConversationService.addMessage(fu.userId, "assistant", text, false, sentByName);
    } else {
      await prisma.followUpStep.update({
        where: { id: step.id },
        data: { status: "FALLIDO", error: result.error || "Error desconocido" },
      });
    }
    return result;
  }

  /**
   * Envío manual desde el panel, sin esperar la fecha ni el horario.
   * Manda el próximo paso pendiente o fallido; si ya se mandaron todos, reenvía el último.
   */
  static async sendNow(id: string, username?: string): Promise<{ ok: boolean; stepKey?: string; error?: string }> {
    await this.ensureTables();
    const fu = await prisma.followUp.findUnique({
      where: { id },
      include: { user: true, steps: { orderBy: { dayOffset: "asc" } } },
    });
    if (!fu) return { ok: false, error: "Seguimiento no encontrado" };

    const step =
      fu.steps.find((s) => s.status === "PENDIENTE" || s.status === "FALLIDO") ||
      [...fu.steps].reverse().find((s) => s.status === "ENVIADO") ||
      fu.steps[0];
    if (!step) return { ok: false, error: "El seguimiento no tiene envíos programados" };

    if (fu.status === "CANCELADO" || fu.status === "CERRADO") {
      await prisma.followUp.update({ where: { id }, data: { status: "ACTIVO" } });
    }

    const result = await this.deliverStep(step, fu, `Envío manual${username ? ` (${username})` : ""}`);
    SSEService.notifyUpdate();
    return { ...result, stepKey: step.stepKey };
  }

  private static async insideServiceWindow(userId: string): Promise<boolean> {
    const last = await prisma.message.findFirst({
      where: { userId, role: "user" },
      orderBy: { createdAt: "desc" },
    });
    return !!last && Date.now() - last.createdAt.getTime() < WA_SERVICE_WINDOW_MS;
  }

  /**
   * Si al cliente se le envió un seguimiento en los últimos días, devuelve el seguimiento
   * y un texto de contexto para que el bot sepa que la respuesta es sobre eso.
   */
  static async getActiveContext(userId: string): Promise<{ followUpId: string; context: string } | null> {
    try {
      await this.ensureTables();
      const step = await prisma.followUpStep.findFirst({
        where: {
          status: "ENVIADO",
          sentAt: { gte: new Date(Date.now() - RESPONSE_WINDOW_MS) },
          followUp: { userId, status: { in: ["ACTIVO", "RESPONDIDO", "PROBLEMA"] } },
        },
        orderBy: { sentAt: "desc" },
        include: { followUp: true },
      });
      if (!step) return null;

      const fu = step.followUp;
      const tipo = fu.type === "REPARACION" ? "una reparación de" : "la compra de";
      const fecha = new Intl.DateTimeFormat("es-AR", { dateStyle: "long", timeZone: TIMEZONE }).format(fu.deliveredAt);
      const context = `SEGUIMIENTO POST ${fu.type === "REPARACION" ? "REPARACIÓN" : "VENTA"} EN CURSO:
Hace poco le escribimos a este cliente para saber cómo le fue con ${tipo} "${fu.item}" (entregado el ${fecha}${fu.notes ? `; detalle: ${fu.notes}` : ""}).
Si su mensaje responde a ese seguimiento:
- Si está conforme, agradecé de forma breve y cordial.
- Si cuenta un problema, falla o reclamo, mostrá empatía, pedí los detalles necesarios (qué pasa y desde cuándo) y avisale que un asesor lo va a contactar a la brevedad para resolverlo. No prometas reparaciones gratuitas ni garantías que no figuren en la base de datos. En la etiqueta CRM marcá sentimiento FRUSTRADO y urgente true.`;
      return { followUpId: fu.id, context };
    } catch (error) {
      console.error("Error buscando seguimiento activo:", error);
      return null;
    }
  }

  /** Registra la respuesta del cliente y marca el seguimiento como respondido o con problema. */
  static async registerResponse(followUpId: string, userId: string, message: string) {
    try {
      const [fu, user] = await Promise.all([
        prisma.followUp.findUnique({ where: { id: followUpId } }),
        prisma.user.findUnique({ where: { id: userId } }),
      ]);
      if (!fu || !user) return;

      const hasProblem = user.isUrgent || user.sentiment === "FRUSTRADO";
      const status = fu.status === "PROBLEMA" || hasProblem ? "PROBLEMA" : "RESPONDIDO";

      await prisma.followUp.update({
        where: { id: followUpId },
        data: { status, lastResponse: message.slice(0, 1000), respondedAt: new Date() },
      });
      SSEService.notifyUpdate();
    } catch (error) {
      console.error("Error registrando respuesta de seguimiento:", error);
    }
  }
}
