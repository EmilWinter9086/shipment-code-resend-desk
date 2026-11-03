import { test } from "node:test";
import assert from "node:assert/strict";
import { decideResend, type Shipment } from "../src/shipment_verification.ts";

const stuck: Shipment = {
  shipmentId: "parcel-42", messageId: "existing-message-id",
  events: [{ kind: "verification_stuck", at: "2026-10-01T10:00:00Z" }],
  proofFiles: [], exception: "none",
};
test("resend a stuck code only while receipt and exception checks allow it", () => {
  assert.equal(decideResend(stuck), "resend");
  assert.equal(decideResend({ ...stuck, proofFiles: [{ name: "signature.pdf", sha256: "a".repeat(64) }] }), "already_received");
  assert.equal(decideResend({ ...stuck, exception: "address_review" }), "operator_review");
  assert.equal(decideResend({ ...stuck, events: [{ kind: "in_transit", at: "2026-10-01T10:00:00Z" }] }), "observe");
  assert.equal(decideResend({ ...stuck, events: [{ kind: "delivered", at: "2026-10-01T10:00:00Z" }] }), "already_received");
});
