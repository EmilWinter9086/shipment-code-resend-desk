export type Shipment = {
  shipmentId: string;
  messageId: string;
  events: Array<{ kind: "in_transit" | "verification_stuck" | "delivered"; at: string }>;
  proofFiles: Array<{ name: string; sha256: string }>;
  exception: "none" | "address_review" | "recipient_unreachable";
};

export function decideResend(shipment: Shipment) {
  if (shipment.events.some(event => event.kind === "delivered") || shipment.proofFiles.length > 0)
    return "already_received" as const;
  if (shipment.exception !== "none") return "operator_review" as const;
  return shipment.events.at(-1)?.kind === "verification_stuck"
    ? "resend" as const : "observe" as const;
}

export class DeliveryError extends Error {
  status: number;
  detail: unknown;
  constructor(status: number, detail: unknown) {
    super("Delivery request rejected");
    this.status = status >= 400 && status < 500 ? status : 502;
    this.detail = detail;
  }
}

type Envelope = { ok: boolean; data?: unknown; error?: unknown; metadata?: unknown };

// Keep the same operation key across retries and across the agent's tool calls.
async function request(path: string, method: "GET" | "POST", operationId?: string) {
  const key = process.env.INFRAI_API_KEY;
  if (!key) throw new Error("Set INFRAI_API_KEY");
  for (let attempt = 0; ; attempt++) {
    const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
    if (operationId) headers["Idempotency-Key"] = operationId;
    const response = await fetch(`https://api.infrai.cc${path}`, { method, headers });
    const envelope = await response.json() as Envelope;
    if (response.status === 429 && attempt < 3) {
      const retry = response.headers.get("Retry-After");
      const seconds = retry === null ? NaN : Number(retry);
      const delay = retry === null ? 0 : Number.isFinite(seconds)
        ? seconds * 1000 : Date.parse(retry) - Date.now();
      await new Promise(resolve => setTimeout(resolve, Math.max(500 * 2 ** attempt, Number.isFinite(delay) ? delay : 0)));
      continue;
    }
    if (!envelope.ok) throw new DeliveryError(response.status, envelope.error);
    if (!response.ok) throw new DeliveryError(response.status, envelope.error);
    return { data: envelope.data, metadata: envelope.metadata };
  }
}

export const infrai = {
  sms: {
    resend: (id: string, operationId: string) => request(`/v1/sms/resend/${encodeURIComponent(id)}`, "POST", operationId),
    events: (id: string) => request(`/v1/sms/events/${encodeURIComponent(id)}`, "GET"),
  },
};

export async function verifyShipment(shipment: Shipment, operationId: string) {
  const decision = decideResend(shipment);
  const resend = decision === "resend" ? await infrai.sms.resend(shipment.messageId, operationId) : null;
  const delivery = await infrai.sms.events(shipment.messageId);
  return { shipmentId: shipment.shipmentId, messageId: shipment.messageId, decision, resend, delivery };
}
