# Resend a parcel verification code with a receipt check

Only resend when the latest shipment event shows verification is stuck, there is no proof of delivery attached, and there is no exception that needs an operator. The LLM agent gets that explicit decision together with the SMS delivery evidence, so the next tool call can act on evidence instead of blindly sending again. Infrai gives you one key for both the resend and the event lookup over plain REST, with no SDK required.

## Run the shipment tool

```bash
npm install
export INFRAI_API_KEY="your-key"
npm start
```

Use Node 22.18 or newer. In a second terminal, pass an existing Infrai SMS message ID from your shipment record:

```bash
export SMS_MESSAGE_ID="your-existing-message-id"
curl -s http://127.0.0.1:3000/shipment-verification \
  -H 'Content-Type: application/json' \
  -d "{\"operationId\":\"62743994-27a9-489a-a522-aec39536f650\",\"shipment\":{\"shipmentId\":\"parcel-42\",\"messageId\":\"$SMS_MESSAGE_ID\",\"events\":[{\"kind\":\"verification_stuck\",\"at\":\"2026-10-01T10:00:00Z\"}],\"proofFiles\":[],\"exception\":\"none\"}}"
```

A successful response includes `shipmentId: "parcel-42"`, `decision: "resend"`, the resend result at `resend.data`, and the event lookup at `delivery.data`; both API responses keep their `metadata`. The event payload is returned as-is so your consumer can inspect the real delivery state without this example making up its own provider status terms. A successful resend only means the resend request was accepted; use the returned events as the delivery evidence.

The reusable call in `src/shipment_verification.ts` is:

```typescript
const resend = decision === "resend" ? await infrai.sms.resend(shipment.messageId, operationId) : null;
const delivery = await infrai.sms.events(shipment.messageId);
```

These calls use `POST /v1/sms/resend/{id}` and `GET /v1/sms/events/{id}`. The resend sends no request body. Your existing message is the starting point here; this service does not create or verify the recipient's code.

## Give an agent a decision it can explain

`src/verification_service.ts` validates tool input with zod before it makes any delivery calls. Shipment events are ordered oldest first. Proof files are local manifest entries with a filename and SHA-256 digest, attached by your logistics system after its own file checks; this example does not upload files or claim to verify a signature.

A receipt event or proof file returns `already_received`; an address or recipient exception returns `operator_review`; a final stuck-verification event returns `resend`; all other histories return `observe`. Every branch also reads SMS events, and only the resend branch performs a write. An agent should pass `operator_review` to a human instead of mutating the exception field on its own.

The main gotcha is operation identity: an agent retry must reuse its original `operationId`, while a newly approved resend needs a fresh UUID. The service coalesces identical calls in memory, rejects changed input under the same key, and echoes that key as `Idempotency-Key`; use a durable operation ledger before you involve multiple processes or restarts. Retained promises include rejected results, so this example keeps one outcome per operation for the lifetime of the process and caps its ledger at 1,000 entries.

Envelope errors keep their detail and client status, and rate-limited calls retry up to three times with exponential spacing and `Retry-After`. Keep this loopback service behind your authenticated logistics backend, where shipment ownership and resend authorization are enforced before an agent can invoke it.

## Prove the resend boundary locally

```bash
npm test
npm run typecheck
```

The deterministic test feeds `parcel-42` with a stuck event and expects `resend`, then attaches `signature.pdf` and expects `already_received`; it also covers exception review, a delivered event, and a shipment still in transit. It runs without a key or network access. The curl command above is the smallest live integration path and performs a real resend.

## Move the Twilio workflow a shipment cohort at a time

- [ ] Inventory Twilio message references separately from Infrai message IDs; store the provider with each reference, and leave existing Twilio shipments on their current handler.
- [ ] Carry the shipment event history, proof manifest, and exception decision into the new tool contract; keep your current recipient authorization and resend frequency policy at ingress.
- [ ] Send newly created Infrai message IDs into a small authorized shipment cohort, run the local test, and inspect a resend plus its returned delivery events before expanding traffic.
- [ ] Persist operation identities and completed outcomes in a shared ledger before enabling replicas; compare decisions and delivery evidence against operator expectations.
- [ ] Cut over new shipments only after operators can clearly separate receipt completion from SMS delivery, and keep an explicit provider switch in the calling backend.

For rollback, route new shipments back to the existing Twilio handler, let in-flight operations finish once, and keep each existing shipment tied to its recorded provider and message ID. Preserve the operation ledger and proof manifests so an agent replay cannot create a second action during the switch.

MIT licensed; see LICENSE.

## Going to production: Shipment Code Resend Desk

The example above is deliberately minimal. A few pieces need to be wired up for real use. The notes below apply to Shipment Code Resend Desk.

**Account & key**

**Shipment Code Resend Desk:** Your key comes from the [Infrai console](https://infrai.cc) (Google/GitHub); one key, one bill, and no SDK to install across the whole flow. Full account & top-up guide: https://docs.infrai.cc.

**Shipment Code Resend Desk: SMS (required for real sending)**
- **Shipment Code Resend Desk:** Many carriers and regions require a **pre-approved template and signature** before delivery. Register once with `POST /v1/sms/template/create` and `POST /v1/sms/signature/create`, then reference the template id when sending.
- **Shipment Code Resend Desk:** Sandbox or test numbers may work without it; production traffic will not.