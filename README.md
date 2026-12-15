# Stalux storefront

The Next.js storefront uses Supabase for Postgres, customer and staff authentication, and catalog media. Staff manage the catalog and orders at `/admin`. Checkout uses PayPal and Shippo.

## Run locally

1. Use Node.js 26 (`nvm install` from the project directory) and install dependencies with `npm ci`.
2. Copy [`.env.example`](.env.example) to `.env.local` and point it at your development Supabase services.
3. Apply the commerce migration and configure the database role using the [setup guide](docs/dropshipping-backend.md).
4. Run `npm run dev` and open [the storefront](http://localhost:8000).

Run the tests with `node --test tests/*.test.cjs` and check types with `npx tsc --noEmit --incremental false`.

## Deploy

Use the [deployment and cutover guide](docs/dropshipping-backend.md) for production environment variables, Supabase configuration, and the one-time import from Medusa.

The storefront was originally based on the [Medusa Next.js Starter](https://github.com/medusajs/nextjs-starter-medusa). See the [license](LICENSE).
