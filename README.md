# Navora Hospitality

Navora is a source-based hospitality marketplace and branch operations workspace. The application stores orders, inventory, bookings, table sessions, invoices, payments, and audit events in PostgreSQL. A Redis-backed worker releases expired holds and escalates overdue support cases.

## Project layout

| Directory | Code |
| --- | --- |
| `frontend/` | Next.js website, dashboards, and venue storefronts |
| `backend/api/` | NestJS API for accounts, orders, bookings, payments, and business operations |
| `backend/worker/` | Redis-backed jobs for expired holds, support cases, and webhooks |
| `backend/database/` | Prisma schema, migrations, and development seed |
| `mobile/` | Flutter Android companion |
| `shared/` | API contracts, validation, and shared configuration |

The frontend talks to the API through the same-origin `/backend` gateway and the Socket.IO proxy. The frontend runs without a database connection. Only backend services connect to PostgreSQL and Redis.

## Run locally

Docker with Compose is required. Run the following commands from the project root.

```bash
cp .env.example .env
docker compose up --build --wait
docker compose --profile dev run --rm seed
```

Open [Navora](http://localhost:3000) and [API documentation](http://localhost:4000/docs). The seed contains fictional venues and development accounts. Choose **Development accounts** on the sign-in page, or sign in with an account such as `manager@aurevia.example` and the local password in `.env.example`. The guest, waiter, chef, reception, admin and developer accounts have separate access. Use the seeded manager's table desk to open a dining session and display its ordering QR code.

Online checkout is enabled only when the Razorpay key ID, key secret, and webhook signing secret are present. The local configuration uses payment at the venue, cash on delivery, and pay at property. Staff record money they actually receive.

## What works

| Area | Included workflows |
| --- | --- |
| Marketplace | Browse and filter restaurants and hotels, view a menu or room list, save venues, and leave a review after a completed visit |
| Food | Place takeaway, delivery, or table orders, submit cooking instructions, redeem limited-use vouchers, track fulfillment, and download invoices |
| Dining | Open a dining session, generate its table QR, join as an independent guest, append a linked kitchen ticket, request service or a bill, and authorize combined payment |
| Reservations | Reserve a table by date, time, and party size, track or cancel it from Plans, and seat the party into a QR ordering session from the branch roster |
| Events | Send a venue an event or catering inquiry, track its status, and review the linked CRM lead in the branch workspace |
| Stays | Check date-specific room availability, reserve AC and non-AC rooms, record front-desk payments, check in and out, and access a private in-stay folio |
| Guest services | Request hotel services from the private folio during a stay. Reception and managers can filter the queue by department and acknowledge or resolve requests. |
| Branch operations | Manage menu stock, vouchers, physical rooms, tables, staff assignments, listing details, support replies, supplier and purchase records, expenses, shifts, leads, housekeeping, maintenance, and incidents |
| Finance | Downloadable invoice PDFs, integer-paise GST, recorded cash refunds, per-order platform commission and captain fees, monthly reports, and verified Razorpay webhooks |
| Owners and staff | Super admin issues owner IDs. Owners create their own branch staff IDs, reset temporary passwords and view attendance. |
| Listing verification | Register a restaurant or hotel, upload private verification documents, and submit to the platform admin for approval. |
| Guest QR | Create a free QR for a venue or restaurant table. Guests can view the venue Wi-Fi details and download their own dining bills. |
| Delivery | Review a captain's licence and vehicle registration, assign ready orders, follow delivery status, and record each captain's earnings. |
| Android | Shared-account Flutter app for customer tracking, kitchens, front desks, dispatch, delivery captains, attendance, and order revenue. See [Android setup](mobile/README.md). |
| Platform | Register a venue for review, publish listings, update the brand name and accent, and view restricted service health and audit history |

The POS, kitchen, and staff entry points run within the Next.js deployment and use the same API and session as the business workspace. The application does not require separate browser storage for carts, bookings, or orders. Browser storage holds appearance and city preferences only. The in-memory cart is lost on a full page reload.

## Dish timing and restaurant hours

In **Dashboard → Menu & inventory**, set **Preparation time (minutes)** for each dish. Diners see dish times before checkout, and can open **Track preparation → Dish estimates** in Account after ordering. The order estimate uses the slowest dish when dishes can be prepared together, plus the earlier kitchen workload. The estimate refreshes as the queue changes. Kitchen staff mark the whole order ready.

In **Dashboard → Restaurant hours**, set opening windows in IST. Hours apply to ordering and the entire 90-minute table reservation. FIFO starts the oldest waiting kitchen ticket first across table, takeaway, and delivery orders. An online checkout joins the kitchen queue after payment is confirmed. The kitchen can finish cooking multiple orders at the same time. FIFO is on by default and can be changed per branch.

## Outbound order and booking webhooks

Set `NAVORA_ORDER_WEBHOOK_URL` to your HTTPS receiver and `NAVORA_ORDER_WEBHOOK_SECRET` to a shared secret of at least 32 characters in the worker environment. The worker sends committed order, payment, delivery, and booking events created after setup. The JSON carries the event ID, type, branch ID, entity ID and creation time. Verify `X-Navora-Signature` using HMAC-SHA256 over `X-Navora-Timestamp` + `.` + the exact request body, reject stale requests, and deduplicate using `X-Navora-Event`. Return a 2xx status to acknowledge delivery. Transient failures retry the same event with backoff, up to eight attempts. Only the platform operator configures this endpoint.

## Develop and test

Requires Node 24 and pnpm 11.25.0. To run the app processes on the host, copy the environment template, export the settings in each service shell, and start PostgreSQL and Redis with `docker compose up -d --wait db redis`. Then run the following commands.

```bash
pnpm install --frozen-lockfile
pnpm generate
pnpm migrate
AUREVIA_ALLOW_SEED=true pnpm seed
pnpm dev
```

Build or run either service from the repository root:

| Service | Build | Start |
| --- | --- | --- |
| Frontend | `pnpm build:frontend` | `pnpm --filter @aurevia/web start` |
| Backend | `pnpm build:backend` | `pnpm --filter @aurevia/api start` and `pnpm --filter @aurevia/worker start` |

For a separate frontend deployment, set `API_INTERNAL_URL` to the API origin at build and runtime. The build uses it for the Socket.IO rewrite. Compose builds separate `frontend` and `backend` images from the root Dockerfile.

Run integration and load checks only against a disposable PostgreSQL database. The tests insert fixtures and inspect persisted state. Start the API with the test gateway configuration from the workflow when exercising signed webhook fixtures. Run these commands with the API and worker running.

```bash
AUREVIA_TEST_DATABASE=true pnpm test
AUREVIA_TEST_DATABASE=true pnpm test:load
pnpm exec playwright install chromium
pnpm test:browser
```

Set `TEST_API_URL` and `TEST_WEB_URL` to override development addresses. Use `CHROMIUM_BIN` to test with a system Chromium. The browser suite uses the development seed with the default local password, and should run against fresh room and menu state. See [verification](docs/verification.md) for test coverage and limits.

## Engineering notes

- [Architecture and data relationships](docs/architecture.md)
- [Deployment, backups, and troubleshooting](docs/operations.md)
- [Remaining items from the master brief](docs/scope.md)
- [Image and font sources](docs/assets.md)

## Instant venue sites and customer apps

Leave **Create my venue website now** selected during listing registration, or open **Dashboard → Website & customer app → Create website now** for an existing venue. Navora creates a venue-specific site and customer web app under `/site/<venue-slug>`. The site can show an opening-soon page before listing approval. Once published, restaurant customers can order food and, where enabled, book tables. Hotel customers can search dates and book rooms. These transactions use the same menu, inventory, reservations, branch dashboard, and platform administration as the Navora marketplace.

The venue owner can set the website name and colour and download separate QR codes for the site and app page. Customers can install the web app from a supported browser on an HTTPS origin. Optional Google Play and Indus Appstore links go to store listings the owner publishes separately. The registrar checkout handles domain availability, fees, ownership and renewal.

### Host custom domains

The instant link works without this setup. To support domains that owners purchase, deploy the site on a public host and set these environment variables for the API and web services where applicable.

| Variable | Value |
| --- | --- |
| `SITE_URL` | HTTPS URL of the canonical marketplace |
| `WEB_ORIGINS` | Canonical marketplace origin |
| `SECURE_COOKIES` | `true` on HTTPS |
| `NAVORA_CUSTOM_DOMAINS` | `true` |
| `NAVORA_DOMAIN_TARGET` | Public DNS hostname pointing to the custom-domain ingress |
| `NAVORA_STOREFRONT_SECRET` | Same random secret of at least 32 characters for the web and API processes |
| `NAVORA_PLATFORM_HOST` | Marketplace hostname for the included Caddy ingress |
| `NAVORA_TLS_EMAIL` | Operator email for certificate issuance |

With the Compose deployment, run `docker compose --profile custom-domains up -d --build`. Open TCP ports 80 and 443 to the ingress, keep the API private, and keep persistent Caddy volumes for certificates. Preserve the original HTTP Host header when using an alternative ingress. Only the verified and published domains returned by the API's `/venue-sites/tls?domain=...` authorization endpoint should receive on-demand certificates.

In the owner dashboard, enter the purchased hostname, add the TXT ownership record, point DNS to the routing target, then choose **Verify DNS ownership**. A `www` hostname can use a CNAME. A root domain needs ALIAS/CNAME flattening or the host's A/AAAA records. The same service then serves that venue at its domain. The instant Navora link remains available. Custom host sessions are separate from marketplace sessions and store transactions stay scoped to the venue.

For the storefront integration suite, use a fresh seeded test database and start the API and web with custom domains and a shared test secret enabled. Run the API outside production mode with `NAVORA_TEST_DNS_SERVER=127.0.0.1:55354` and configure the existing test Razorpay environment. Run `AUREVIA_TEST_DATABASE=true pnpm test:sites` with `TEST_API_URL` and `TEST_WEB_URL` set to the two services. The suite sends DNS queries to a local fixture and does not purchase or modify public domains.
