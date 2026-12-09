# Stalux dropshipping backend

Run the storefront on Node.js 22 or later. The production storefront keeps using its configured Medusa backend until the deployment sets `STALUX_COMMERCE=postgres`. In Postgres mode the same URLs use the new backend and `/admin` opens the staff workspace. `STALUX_CHECKOUT_ENABLED=true` opens new PayPal payment attempts. Existing captures and reconciliation can still complete during a pause.

## Set up an isolated environment

- Create separate staging and production Supabase projects. Confirm the production data region before provisioning. For US East, configure both the Supabase project and Next.js functions in Northern Virginia.
- Apply the SQL under `supabase/migrations` to the intended project. Run the migration with the project owner's database connection. For runtime use a separate login role with `USAGE` on `commerce`, the necessary `SELECT`, `INSERT`, `UPDATE`, and `DELETE` grants in that schema, and `USAGE` and `SELECT` on its sequences. The browser uses Supabase Auth cookies. The commerce schema stays private and outside the Supabase Data API.
- Configure verified email authentication with custom SMTP, an allowed callback at `/auth/callback`, and staff TOTP. For the first administrator, create the verified Auth user and insert their ID into `commerce.staff` with role `admin`. Use the admin to invite additional staff. Configure email templates to pass the token hash and corresponding OTP type to the callback so links also work on another browser. The recovery page also works for customers with a verified email matching their imported account.
- Use matching PayPal test client IDs for the browser and server and a Shippo test token. Register `/api/paypal/webhook` in that PayPal app for capture completion, pending, declines, refunds, and reversals. Configure a scheduler to GET `/api/commerce/worker` every minute with `Authorization: Bearer <CRON_SECRET>`. Set up alerts for failed worker runs and failed webhook delivery.
- Configure backups for Postgres and catalog media. Keep legacy media URLs available until the objects have been copied and the catalog URLs verified. Database backups alone do not contain storage objects.

### Environment variables

| Variable                                                                              | Setting                                                                     |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `STALUX_COMMERCE`                                                                     | `postgres` on the new deployment                                            |
| `STALUX_DATABASE_URL`                                                                 | Supabase transaction pooler URL for the server's commerce role              |
| `STALUX_CHECKOUT_ENABLED`                                                             | Set `true` when ready for new PayPal attempts                               |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`                    | Project URL and publishable Auth key                                        |
| `SUPABASE_SERVICE_ROLE_KEY`                                                           | Server-only key for catalog photo uploads and staff invitations             |
| `NEXT_PUBLIC_BASE_URL`                                                                | Store origin for Auth and order-transfer links                              |
| `PAYPAL_ENVIRONMENT`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID` | PayPal environment and server credentials. Use `sandbox` in staging         |
| `NEXT_PUBLIC_PAYPAL_CLIENT_ID`                                                        | Client ID for the same PayPal app                                           |
| `SHIPPO_API_TOKEN`                                                                    | Server-only Shippo token                                                    |
| `RESEND_API_KEY`, `STALUX_FROM_EMAIL`                                                 | Transactional email key and verified sender for order and shipment messages |
| `CRON_SECRET`                                                                         | Worker endpoint authorization secret                                        |

## Rehearse the migration

Run the exporter against the source Medusa admin API with a short-lived admin token. Keep exports outside the repository because they contain addresses and order data. Set `STALUX_DATABASE_URL` to the isolated target when importing.

```sh
node scripts/migrate-medusa.cjs export /private/tmp/stalux-medusa-export.json
node scripts/migrate-medusa.cjs preview /private/tmp/stalux-medusa-export.json
node scripts/migrate-medusa.cjs apply /private/tmp/stalux-medusa-export.json
```

For a blank environment, run `node scripts/migrate-medusa.cjs seed` to install the taxonomy and default templates.

Review missing and duplicate manufacturer part numbers, incomplete shipping setups, ambiguous USD prices, and missing capture references. Staff reconfirm sellable quantities in the new admin. Imported counts never become confirmed supplier stock. The importer carries over supported order-wide promotion codes and reports complex rules for review. Compare the exported Medusa tax regions to the store's approved US tax settings. Enter the verified state rules in Admin or supply an `approvedTaxRules` array in the import file containing `state`, `rate_bps`, and `tax_shipping` for each supported destination. A state without an approved rule cannot enter payment.

## Verify and cut over

1. Run `node --test tests/*.test.cjs` and `npx tsc --noEmit --incremental false`. The local tests use embedded Postgres and simulated PayPal and Shippo responses.
2. On staging, confirm real Auth email delivery and TOTP, a PayPal sandbox order and refund, and Shippo test quotes for at least two supplier locations. Check purchase orders and partial tracking. Test concurrent checkout from separate database connections and compare warm add-to-cart latency against the current store from the same US location. Record p95 and measure provider calls separately.
3. Pause old Medusa checkout and admin writes. Drain or assign all in-flight captures and document open legacy supplier orders before importing the final export. Reconcile catalog, order, capture, refund, and stock totals. Keep legacy order and asset access during the migration window.
4. Deploy the verified Postgres build with checkout paused, confirm the catalog and admin, then reopen checkout. Restore the previous deployment if an issue occurs before the new system takes orders. After it takes orders, pause checkout during recovery and keep the new database and payment webhooks authoritative for those orders.
