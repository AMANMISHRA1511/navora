# Verification

Automated checks use PostgreSQL and Redis. Tests that cover captured-payment events sign fixtures with a test-only webhook secret and inspect the resulting database records. Live provider checkout and settlements require a merchant sandbox.

| Master brief scenarios | Automated coverage |
| --- | --- |
| 1, 2 and 8 | Parallel transactions compete for the final serving, overlapping room, and last voucher use. The database also rejects a directly inserted overlapping booking. |
| 3, 4, 5, 6, 7, 12 and 24 | Separate table guests, private orders and bills, supplemental kitchen ticket, waiter assignment, acknowledgment, and authorized cash allocation. |
| 9, 10 and 11 | Signature rejection, duplicate event processing, worker expiry and stock release, and late capture reconciliation. |
| 13 and 21 | Tenant and role boundaries, denied customer resource access, and audited developer deletion denial. |
| 14, 15 and 18 | Verified order completion updates stock movements, invoices and CRM. A negative review creates a support case, and late cases escalate. |
| 16 and 17 | Socket.IO event replay after reconnection and live stock availability after committed menu edits. |
| 19 | Hotel checkout revokes the private guest link. |
| 20 and 23 | Integer-paise GST totals and summary reconciliation with invoice, discount and partial cash refund records. |
| 22 | A 64-request concurrency check interleaves venue reads, reports, and contested checkouts. |
| 25 | A fully discounted order consumes stock and produces a zero-total invoice and promotion audit record. |

The browser runner covers marketplace filtering, sign-in, takeaway checkout, kitchen ticket progression, cashier payment and invoice visibility, QR dining entry and waiter acknowledgment, room reservation, and mobile navigation. The production-capacity and full accessibility assessment remain open.

The verified local run reported 20 passing Node tests and a passing Chromium suite. Both Socket.IO transports connected through Next.js. The load check completed all 64 requests, granting one order and one booking. Both Prisma migrations applied on a fresh PostgreSQL database, and a separate dump and restore preserved all six seeded listings.

The application image built successfully. The packaged image migrated a fresh database, seeded the development data, and ran the API, worker, and web server against PostgreSQL and Redis on a Docker bridge. Chromium passed against the packaged app. The managed environment's Docker storage limited validation of the full multi-container Compose topology.

The Navora redesign passed the production build, 21 unit and integration checks, the Chromium workflow suite, and the 64-request concurrency check. The browser suite covers the redesigned property filters and checkout, QR entry and waiter requests, mobile navigation, and the owner and admin dashboards. The owner overview integration test reconciles the counts and invoiced revenue with branch records and checks that other roles and branches are denied.

The reservations, events, and guest services release passed 23 unit and integration checks, the expanded Chromium suite, and the 64-request concurrency check. The checks cover contested table capacity, cancellation and QR seating, duplicate event inquiries, linked CRM status, guest service processing, and access revocation at checkout.
