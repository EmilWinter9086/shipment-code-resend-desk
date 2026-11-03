import { createServer } from "node:http";
import { z } from "zod";
import { DeliveryError, verifyShipment } from "./shipment_verification.ts";

const bodySchema = z.object({
  operationId: z.string().uuid(),
  shipment: z.object({
    shipmentId: z.string().min(1),
    messageId: z.string().min(1),
    events: z.array(z.object({
      kind: z.enum(["in_transit", "verification_stuck", "delivered"]),
      at: z.string().datetime(),
    }).strict()).max(100),
    proofFiles: z.array(z.object({ name: z.string().min(1), sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict()).max(20),
    exception: z.enum(["none", "address_review", "recipient_unreachable"]),
  }).strict(),
}).strict();

// A single-process example: use a durable operation ledger before running replicas.
const operations = new Map<string, { input: string; result: ReturnType<typeof verifyShipment> }>();

createServer(async (req, res) => {
  const reply = (status: number, value: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(value));
  };
  if (req.method !== "POST" || req.url !== "/shipment-verification") {
    reply(404, { error: "Route not found" });
    return;
  }
  try {
    let raw = "";
    for await (const chunk of req) {
      raw += chunk.toString();
      if (Buffer.byteLength(raw) > 32768) { reply(413, { error: "Body too large" }); return; }
    }
    const parsed = bodySchema.safeParse(JSON.parse(raw));
    if (!parsed.success) { reply(400, { error: parsed.error.flatten() }); return; }
    const { shipment, operationId } = parsed.data;
    const input = JSON.stringify(shipment);
    const previous = operations.get(operationId);
    if (previous && previous.input !== input) { reply(409, { error: "Operation key already belongs to another input" }); return; }
    if (!previous && operations.size >= 1000) { reply(503, { error: "Operation ledger at capacity" }); return; }
    const result = previous?.result ?? verifyShipment(shipment, operationId);
    operations.set(operationId, { input, result });
    reply(200, await result);
  } catch (error) {
    if (error instanceof SyntaxError) reply(400, { error: "Expected JSON" });
    else if (error instanceof DeliveryError) reply(error.status, { error: error.detail });
    else reply(502, { error: "Delivery request could not complete" });
  }
}).listen(3000, "127.0.0.1", () => console.log("Shipment verification listening on http://127.0.0.1:3000"));
