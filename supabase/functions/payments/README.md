# Safepay sandbox payments

Status: **written and tested locally, not applied or deployed anywhere.** Nothing here has touched your live Supabase project.

## What is in the box
| Piece | File |
|---|---|
| Database (tables, RLS, functions) | `supabase/migrations/20261204090000_safepay_payments.sql` |
| Start / verify a payment | `supabase/functions/payments/` (needs a signed-in user) |
| Safepay webhook | `supabase/functions/safepay-webhook/` (`verify_jwt = false`; the HMAC signature is the login) |
| Shared Safepay code | `supabase/functions/_shared/safepay/` |
| Pages | `/app/agreements/:id/pay/:index` (summary + Pay now), `/app/payments/:id` (result), a "Payments" card on every executed agreement that has an agreed payment |

## Secrets (Supabase function secrets only, never `.env`)
```
supabase secrets set SAFEPAY_SECRET_KEY=... SAFEPAY_API_KEY=... SAFEPAY_WEBHOOK_SECRET=... APP_URL=http://localhost:8080 SAFEPAY_CURRENCY=PKR
```
Sandbox only: `safepayClient.ts` refuses any host except `https://sandbox.api.getsafepay.com`.

## Test in a safe place first
Use a separate Supabase project (or `supabase start` locally), not the live one. The webhook needs a public HTTPS URL, which a deployed function on that test project provides.

## Known unknowns (check on the first sandbox run)
1. The amount unit: the code sends the smallest unit (x100). Safepay's docs are ambiguous for PKR.
2. The Reporter API response fields (`data.tracker.state`, `purchase_totals.quote_amount`) follow the docs but were not run against a real account.
3. `@sfpy/node-core` builds the checkout URL (`checkouts.payment.create`); its constructor options follow the docs.
4. Card entry happens on Safepay's hosted page. No embedded card form was found in the docs.
