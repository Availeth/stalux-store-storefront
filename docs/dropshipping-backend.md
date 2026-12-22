# Stalux dropshipping backend

Run the storefront on Node.js 26. Supabase Postgres serves commerce data, Supabase Auth handles customer and staff accounts, and `/admin` opens the Stalux staff workspace. `STALUX_CHECKOUT_ENABLED=true` opens new PayPal payment attempts. Existing captures and reconciliation can still complete during a pause.

## Set up an isolated environment

- Use separate Supabase projects for staging and production. Put the storefront's server functions close to its database.
- Apply the [commerce migrations](../supabase/migrations/) in timestamp order through the Supabase CLI using the project owner's connection. The initial migration creates the private `commerce` schema and the public-read `catalog-media` bucket. Keep `commerce` out of the Data API's exposed schemas.
- In Supabase Auth, set Site URL to the storefront origin and allow the exact `https://<store-domain>/auth/callback` URL. Enable email confirmation, configure custom SMTP, and use token-hash links for account confirmation, staff invitations, and customer recovery. For example, the email-confirmation link is `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email`. Use `type=invite` for staff invites and `type=magiclink` for the recovery page's magic links. For the first administrator, create a verified Auth user and assign their user ID in `commerce.staff` with role `admin`. Staff can sign in at `/admin` with their email and password or request an email sign-in link.
- Use PayPal sandbox credentials and a Shippo test token in staging. The initial daily schedule in `vercel.json` runs `/api/commerce/worker` during the 08:00 UTC hour. Use a commercial hosting plan and switch the schedule to `* * * * *` before selling so that expired reservations, capture recovery and email retries are handled promptly. Verify that the Vercel plan supports this frequency before deploying. For a separate scheduler, remove the Vercel schedule and send a GET every minute with `Authorization: Bearer <CRON_SECRET>`. Use separate secrets for each environment. Set up alerts for failed worker runs and failed webhook delivery.
- Configure backups for Postgres and catalog media. Database backups alone do not contain storage objects.

### Database role and connection

After applying the migration, create a dedicated `stalux_app` login role as the migration owner. Set its password with `\password stalux_app` in `psql` or through a secure database client.

```sql
create role stalux_app login;
grant usage on schema commerce to stalux_app;
grant select, insert, update, delete on all tables in schema commerce to stalux_app;
grant usage, select on all sequences in schema commerce to stalux_app;
alter default privileges in schema commerce
  grant select, insert, update, delete on tables to stalux_app;
alter default privileges in schema commerce
  grant usage, select on sequences to stalux_app;
```

On Vercel, use the Supabase **Transaction pooler** URL from the project's Connect panel. Substitute the username `stalux_app.<project-ref>` and its URL-encoded password and keep port `6543`. Download the CA certificate from the project's Database settings and put its base64-encoded PEM contents on one line in `STALUX_DATABASE_CA_BASE64`. Remove `sslmode`, `sslrootcert`, and other SSL options from `STALUX_DATABASE_URL` so the app can use the supplied CA to verify the connection. A certificate path from a local machine won't exist on Vercel. For standalone migration commands use the owner's direct connection or session pooler with the local client's TLS settings.

### Environment variables

Set values separately for Production and Preview. See [the environment template](../.env.example).

| Variable                                                                              | Setting                                                                     |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `STALUX_DATABASE_URL`                                                                 | Supabase transaction pooler URL for the server's commerce role              |
| `STALUX_DATABASE_CA_BASE64`                                                           | Base64-encoded Supabase CA certificate for database TLS verification       |
| `STALUX_CHECKOUT_ENABLED`                                                             | Start with `false`. Set `true` only after checkout verification              |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`                    | Project URL and publishable Auth key                                        |
| `SUPABASE_SECRET_KEY`                                                                 | Server-only `sb_secret_...` key for catalog uploads and staff invites. Existing `SUPABASE_SERVICE_ROLE_KEY` values are also accepted |
| `NEXT_PUBLIC_BASE_URL`                                                                | Store origin for Auth and order-transfer links                              |
| `PAYPAL_ENVIRONMENT`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID` | PayPal app credentials. Use `live` in production and `sandbox` in staging   |
| `NEXT_PUBLIC_PAYPAL_CLIENT_ID`                                                        | Client ID for the same PayPal app                                           |
| `SHIPPO_API_TOKEN`                                                                    | Server-only Shippo token                                                    |
| `RESEND_API_KEY`, `STALUX_FROM_EMAIL`                                                 | Transactional email key and verified sender for order and shipment messages |
| `CRON_SECRET`                                                                         | Worker endpoint authorization secret                                        |

Remove the old `MEDUSA_*`, `NEXT_PUBLIC_MEDUSA_*`, and `STALUX_COMMERCE` settings from the storefront deployment. Keep migration credentials in the one-off export environment.

## Launch with a fresh catalog

1. Run `node scripts/migrate-medusa.cjs seed` from the repository with `STALUX_DATABASE_URL` pointing to the production commerce schema. This adds the default categories and specification templates. Use this path when the old products and orders were test records.
2. Sign in to `/admin`. Add a real supplier and ship-from address under **Suppliers**. Under **Products**, set one USD price, quantity, supplier, packed weight and dimensions per product. Use the ship-from override if the product ships from another location. Saving updates stock directly. Changing the supplier or address keeps the quantity. A quantity of zero allows publication and keeps the product out of stock.
3. Confirm the merchant's sales tax collection obligations before accepting live orders. New checkout totals include the merchandise subtotal, shipping charges and discounts.
4. In Vercel Production set `PAYPAL_ENVIRONMENT=live`. Use the same live client ID for `PAYPAL_CLIENT_ID` and `NEXT_PUBLIC_PAYPAL_CLIENT_ID` and use that app's live `PAYPAL_CLIENT_SECRET`. Create a webhook on that live app at `https://www.staluxautomation.com/api/paypal/webhook` and set its ID as `PAYPAL_WEBHOOK_ID`. Subscribe to capture completed, pending, declined or denied, refunded, and reversed events. Use a live Shippo token and configure the commerce worker. Without a verified Resend sender and API key, confirmations and shipment messages stay queued. Monitor unsent messages in Settings and handle updates manually until delivery is connected.
5. Deploy with checkout paused. Check **Admin → Settings → Checkout readiness** for stock and service configuration. Use **Check PayPal connection and webhook** to confirm PayPal recognizes the app and webhook. The production check expects the exact www URL above even if the account redirect origin is a Vercel alias. Check worker logs for successful scheduled calls, and verify that the sender can deliver mail. Test the entire checkout on staging with sandbox credentials and an isolated database.
6. Once the catalog, destinations, and live credentials are ready, set `STALUX_CHECKOUT_ENABLED=true` in Vercel Production and deploy. Verify a real order with a separate buyer account and confirm the capture, storefront order, and confirmation email before sharing the store with customers.

## Manage customer fulfillment

Apply the [fulfillment migration](../supabase/migrations/20261222050200_order_fulfillment_override.sql) before deploying this version. Existing orders default to **Automatic**.

Administrators and operations staff can open **Customer orders**, search by number, name, or email, then select an order. **Automatic** uses recorded shipment quantities to show Unfulfilled, Partially shipped, or Shipped. Imported orders use their original fulfillment status.

To set a customer-visible status, select it and choose **Update fulfillment**. The selection stays in place until staff switch back to **Automatic**. Each change records the staff ID and time. Manual updates leave PayPal, purchase orders, inventory, and tracking unchanged. For example, selecting Canceled only changes the displayed fulfillment status. Handle supplier cancellation and refunds separately.

To add tracking and queue the shipment email, open the linked supplier order and record a shipment. Customers can see their status and tracking on the confirmation page and in their account.

## Migrate existing customer records

Run the exporter against the source Medusa admin API with a short-lived admin token. Keep exports outside the repository because they contain addresses and order data. Set `STALUX_DATABASE_URL` to the isolated target when importing.

```sh
node scripts/migrate-medusa.cjs export /private/tmp/stalux-medusa-export.json
node scripts/migrate-medusa.cjs preview /private/tmp/stalux-medusa-export.json
node scripts/migrate-medusa.cjs apply /private/tmp/stalux-medusa-export.json
```

Review missing and duplicate manufacturer part numbers, incomplete shipping setups, ambiguous USD prices, and missing capture references. Imported products start at zero stock. Set the quantity in the new admin. For older products with multiple variants, saving keeps the first active variant in catalog order and deactivates the others without deleting them. The importer carries over supported order-wide promotion codes and reports complex rules for review. Historical orders retain their original tax amounts. Legacy state tax rules can be imported as records using `approvedTaxRules` and remain available for reference.

### Verify a migration cutover

1. Run `node --test tests/*.test.cjs` and `npx tsc --noEmit --incremental false`. The local tests use embedded Postgres and simulated PayPal and Shippo responses.
2. On staging, confirm Auth email delivery and staff permissions, a PayPal sandbox order and refund, and Shippo test quotes for at least two supplier locations. Check purchase orders and partial tracking. Test concurrent checkout from separate database connections and compare warm add-to-cart latency against the current store from the same US location. Record p95 and measure provider calls separately.
3. Pause old Medusa checkout and admin writes. Drain or assign all in-flight captures and document open legacy supplier orders before importing the final export. Reconcile catalog, order, capture, refund, and stock totals. Keep legacy order and asset access during the migration window.
4. Deploy with checkout paused. Confirm that the catalog, images, account recovery, staff sign-in, and protected worker endpoint work against the production project. Verify the live PayPal webhook destination and move it to `/api/paypal/webhook` for the new order flow. Keep any unresolved legacy captures or refunds assigned to their existing reconciliation process.
5. Enable checkout after the staging payment, refund, and shipping checks pass, production has available stock, and the merchant confirms its sales tax obligations. Deactivate the Medusa backend after the final data and image checks and legacy payment reconciliation.
