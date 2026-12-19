# Approval-first outreach

This branch supports disconnected review, signed Gmail draft creation with browser OAuth, and manual recording. The production CRM uses browser-based Gmail conversation previews. Outreach uses a separate server boundary. No server OAuth callback, token store, reviewer identity provider, background researcher or live sending gateway has been provisioned. The default Worker rejects every approval and send request. The only gateway supplied in this branch is an in-memory test double.

## Try locally

Use Node 24. Run `node build.mjs`, then `node --test tests/outreach.test.mjs tests/gmail-draft.test.mjs`. Run `node tests/preview.mjs` and open http://127.0.0.1:8197. This creates an in-memory SQLite database with five fictional organisations on reserved .example domains. Restart to reset. For screenshots, start the preview and run `python tests/browser.py` with Playwright installed and optionally CHROMIUM_PATH set to a local Chromium executable. Run `python tests/gmail-signature-browser.py` for a mocked Gmail signature and draft flow. Neither test contacts a real mailbox.

## Daily use

On Today, paste JSON or CSV into Import prospects and preview the rows. Required keys are name, website, city, sector, source, offer and reason. Optional fields are email, contactPage, angle, subject and body. Email means a business address the researcher verified. A contact page allows research to continue without an address. Review duplicate warnings against the directory. Confirm a distinct organisation only when appropriate. The unique import identity includes name, city and website. The server revalidates on save. Companies get no deals or tasks from intake.

Review individual drafts in Today or from the company. Enter only the email body; do not include a hand-written signature. Drafts support plain text, comma-separated Cc/Bcc and a single primary recipient for delivery.

### Use your real Gmail signature

In Gmail, set your signature default for new emails on the primary sam@assemblytickets.com account. Connect Gmail from the review or from Connections. The CRM loads the send-as signature from Gmail using the existing read-only permission; it is not hard-coded or saved into the editable body. Links, styling and hosted images in the returned HTML are retained. The preview is sandboxed. A missing signature or the wrong account blocks signed draft creation and approval.

Choose **Create Gmail draft** only after reviewing the recipient, subject, body and signature. Google may prompt for the additional gmail.compose permission (which Gmail defines to include draft management and sending); this implementation only calls drafts.create and never calls a send endpoint. A fresh signature and the saved CRM version are checked before creating the draft. If the signature changes, reopen review. The draft is UNSENT and you can open it in Gmail Drafts to make the final review and send yourself. A linked follow-up is drafted in the original thread when its subject and Message-ID headers can be verified. If a draft request has an unknown outcome, check Gmail Drafts before retrying. No additional action is scheduled.

Gmail exposes the send-as HTML signature, not necessarily all separately configured named or reply-specific signatures. Gmail-hosted image URLs can be preserved, but actual rendering and any CID-only images must be checked in Gmail itself. Live Gmail behaviour is not verified by the fixture tests.

Attachments are unsupported. Manual events explicitly record activity outside the CRM. When recording an outgoing event, save the text sent and link the actual Gmail conversation. Manual events do not assert a server-verified signature snapshot. Paste the hex thread ID from the linked Gmail conversation and enter the actual recipient and date. Set a review date when recording a first contact or follow-up. The due date exposes a follow-up draft workflow. A manual correction changes the reply classification. Recipient suppression for a recorded bounce or opt-out is deliberately sticky. Positive outcomes offer the existing Create deal form. Date filters on the report select the company's first-contact cohort and include later outcomes.

## Migration and rollback

For an isolated D1 sandbox, apply migrations/0001_outreach.sql once before starting this branch. The existing records table is reused. All other tables and the trigger are additive. Use the existing hosting authentication perimeter for the manual CRM workflow. The repository only enforces same-origin writes on the original CRM routes. An Origin header cannot establish reviewer identity.

Roll back the application to the preceding commit and leave the additive tables intact. This preserves drafts, approval evidence, suppression and imported company records. Export and retain those tables before any separately approved schema removal. Avoid deleting imported companies as users may have associated contacts or deals since intake. No live migration was run.

## Optional automation

POST /outreach/import accepts only a rows array as import data. Configure OUTREACH_IMPORT_TOKEN as a dedicated server secret and send it as a bearer token from a trusted intake job. With no secret the route is disabled. It calls the same validator and cannot resolve ambiguous duplicates, edit deals or approve messages. Keep this operation separate from mailbox identity and transport. No automated schedule is installed.

## Mailbox setup still required

To enable real sending in a separate reviewed change, implement the private OUTREACH_GATEWAY contract in outreach-worker.mjs. Its signature(req) method must fetch the current HTML signature for the same verified primary mailbox through users.settings.sendAs.get (gmail.readonly suffices); it must not use a cached or submitted value. Its reviewer method must validate a server-side signed session for sam@assemblytickets.com and bind consent to the same mailbox. Never trust a submitted email, a plain forwarded header or a browser Gmail preview token. The existing Connect Gmail button and Dot connection do not enable this gateway.

In Google Cloud enable the Gmail API, configure the consent screen and a Web OAuth client with the exact HTTPS callback implemented by the gateway. Sam grants offline access in that server-side authorisation-code flow, with state/PKCE and mailbox identity verification. Store the OAuth secret and refresh token only in server secrets or an encrypted token store. Configure scopes for gmail.send and gmail.readonly when reply bodies and sent-message search are necessary for opt-outs and reconciliation. Gmail metadata alone omits the body. Limit reads to linked threads, receipt lookup and recipient safety checks. See [Gmail scopes](https://developers.google.com/workspace/gmail/api/auth/scopes).

The gateway must check incoming replies, bounces, opt-outs and suppression immediately before delivery, add a stable RFC Message-ID derived from the reserved token and return Gmail message ID, thread ID and provider timestamp. Its findReceipt method must verify that token, sender and receipt. Missing evidence keeps the reservation locked. The approval and exact message snapshot (including signatureHtml) persist before transport. The deliver method must render the escaped plain-text body followed by the exact reviewed signatureHtml once, with no additional signature or later lookup; the Worker rejects missing or changed signatures before reserving an approval. Receipt finalisation and timeline logging are one database transaction. A failed finalisation can be reconciled without another delivery. The sync method accepts only events on known threads, persists message IDs and permits human correction. Incoming content never triggers delivery. There is no background sync in this version. Use manual outcome entry until server-side authentication, provider behaviour and reconciliation have been tested with a separate sandbox mailbox.
