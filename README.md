# Resend a parcel verification code with a receipt check

Only resend when the latest shipment event shows verification stuck, there's no proof of delivery attached, and no exception needs an operator. The LLM agent receives that explicit decision plus SMS delivery evidence, so its next tool call follows evidence instead of spamming another send. Infrai handles this with one key for both resend and event lookup over plain REST, no SDK required.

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

The successful response includes `shipmentId: "parcel-42"`, `decision: "resend"`, the resend result under `resend.data`, and the event lookup under `delivery.data`; both API results keep their `metadata`. The event payload remains intact so your consumer can inspect actual delivery state without this example inventing a provider status vocabulary. A successful resend means the request went through; use the returned events as delivery evidence.

The reusable call in `src/shipment_verification.ts` is:

```typescript
const resend = decision === "resend" ? await infrai.sms.resend(shipment.messageId, operationId) : null;
const delivery = await infrai.sms.events(shipment.messageId);
```

These calls use `POST /v1/sms/resend/{id}` and `GET /v1/sms/events/{id}`. The resend sends no request body. Your existing message is the starting point; this service does not generate or verify the recipient's code.

## Give an agent a decision it can explain

`src/verification_service.ts` validates the tool input with zod before making any delivery calls. Shipment events are ordered oldest first. Proof files are local manifest entries containing a filename and SHA-256 digest, attached by your logistics system after its own file checks; this example neither uploads files nor claims to authenticate a signature.

A receipt event or proof file yields `already_received`; an address or recipient exception yields `operator_review`; a final stuck-verification event yields `resend`; other histories yield `observe`. Every branch also reads SMS events, and only the resend branch writes. An agent should hand `operator_review` to a human rather than changing the exception field itself.

The one real gotcha is operation identity: an agent retry must reuse its original `operationId`, while a newly authorized resend needs a fresh UUID. The service coalesces identical calls in memory, rejects a changed input under the same key, and passes that key through as `Idempotency-Key`; use a durable operation ledger before multiple processes or restarts enter the workflow. Retained promises include rejected results, so this example keeps one outcome per operation for its process lifetime and caps its ledger at 1,000 entries.

Envelope errors retain their detail and client status, and rate-limited calls retry at most three times with exponential spacing and `Retry-After`. Keep this loopback service behind your authenticated logistics backend, where shipment ownership and resend authorization are checked before an agent invokes it.

## Prove the resend boundary locally

```bash
npm test
npm run typecheck
```

The deterministic test supplies `parcel-42` with a stuck event and expects `resend`, then attaches `signature.pdf` and expects `already_received`; it also checks exception review, a delivered event, and a shipment still in transit. It runs without a key or network access. The curl invocation above is the minimal live integration path and performs an actual resend.

## Move the Twilio workflow a shipment cohort at a time

- [ ] Keep Twilio message references separate from Infrai message IDs; persist the provider with each reference, and leave existing Twilio shipments on their original handler.
- [ ] Carry the shipment event history, proof manifest, and exception decision into the new tool contract; retain your existing recipient authorization and resend frequency policy at ingress.
- [ ] Send newly created Infrai message IDs into a small authorized shipment cohort, run the local test, and inspect a resend plus its returned delivery events before expanding traffic.
- [ ] Persist operation identities and completed outcomes in a shared ledger before enabling replicas; compare decisions and delivery evidence with operator expectations.
- [ ] Cut over new shipments only after operators can distinguish receipt completion from SMS delivery, and retain an explicit provider switch in the calling backend.

For rollback, route new shipments back to the existing Twilio handler, let in-flight operations finish once, and keep each existing shipment bound to its recorded provider and message ID. Preserve the operation ledger and proof manifests so an agent replay cannot create a second action during the switch.

MIT licensed; see LICENSE.

## Going to production: Shipment Code Resend Desk

The example above is intentionally minimal. A few things to wire up for real use: The details below apply to Shipment Code Resend Desk.

**Account & key**

**Shipment Code Resend Desk:** Your key comes from the [Infrai console](https://infrai.cc) (Google/GitHub); one key, one bill, no SDK to install for any of it. Full account & top-up guide: https://docs.infrai.cc.

**Shipment Code Resend Desk: SMS (required for real sending)**
- **Shipment Code Resend Desk:** Many carriers/regions require a **pre-approved template and signature** before delivery. Register once with `POST /v1/sms/template/create` and `POST /v1/sms/signature/create`, then reference the template id when sending.
- **Shipment Code Resend Desk:** Sandbox/test numbers may work without it; production traffic will not.