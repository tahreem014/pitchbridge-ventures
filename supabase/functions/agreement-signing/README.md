# agreement-signing

Server side of electronic signing for investment agreements. One function, three actions (all need a signed-in user):

| action        | what it does |
|---------------|--------------|
| `send_code`   | Emails a 6-digit code to the address **registered on the caller's account** (never one from the request). Only a keyed hash of the code is stored; the code is never returned, stored or logged. |
| `verify_code` | Checks the typed code. 10 minutes, 5 tries, single use, bound to one person, one agreement and one version. |
| `finalize`    | After both parties have signed: builds the signed PDF from the recorded agreement (same builder as the website), stores it in the private `signed-agreements` bucket without ever overwriting, and records its SHA-256. |

All rules about who may do what live in the database functions (`supabase/migrations/20261125100000_electronic_signatures.sql`).
The code functions are callable only with the service role, so nobody can request, read or verify a code except through this function.

## Secrets

Set these once (Project settings > Edge Functions > Secrets, or `supabase secrets set NAME=value`):

| name | needed | what |
|------|--------|------|
| `RESEND_API_KEY` | yes | API key of the Resend account that sends the codes |
| `MAIL_FROM` | yes | sender, for example `PitchBridge <signing@your-verified-domain.com>` (the domain must be verified in Resend to email people other than the account owner) |
| `AGREEMENT_OTP_PEPPER` | no | long random string that keys the code hashes; if missing the service-role key is used |

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by Supabase.

If the mail secrets are missing the function **fails closed**: it answers 503 `email_not_configured`, no code exists, and nobody can sign.

## Deploy

```
supabase functions deploy agreement-signing --project-ref <ref>
```

The function imports the shared agreement code from `../_shared/agreement/` (the website imports the very same files through `src/lib/agreement*.ts`), so deploy from the repository root.

## Tests

`src/test/agreementSigningHandler.test.ts` runs the handler in Node with fake dependencies (no email is sent, no database is touched).
