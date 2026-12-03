# Scope and remaining work

The repository implements the end-to-end workflows listed in the README. It is a working foundation for the master brief. Full commercial rollout and the following areas remain open.

| Brief area | Current coverage and remaining work |
| --- | --- |
| Identity and tenancy | Password sessions and scoped roles work. Email verification, recovery, OTP, MFA, OAuth, role editing, staff invitations, and commercial branch limits remain open. |
| Discovery and listings | Search by name, category, city and locality. Distance search, GPS, MapLibre, external serviceability, event discovery, and recommendation engines remain open. |
| Operations | Cashier, kitchen, table reservations and seating, reception, in-stay guest service requests, and support have working state transitions. Event inquiries create CRM leads. Venue-specific reservation hours, confirmed banquet bookings, deposits, room-service food orders, recipe inventory, dynamic add-ons, split payments, deeper scheduling, and independent POS deployments remain open. |
| Payments and finance | Booking and food cash payments, signed Razorpay capture handling, case review, manual cash refund records, GST snapshots, and monthly summaries work. Cashfree, Stripe, vendor settlements, gateway refunds, statutory credit notes, configurable lodging tax, and double-entry accounting remain open. |
| Back office | Branch records, lead and expense tracking, CRM summaries, staff assignments, housekeeping, and incident records work. Dedicated procurement, payroll, recruitment, campaigns, assets, warehouses, and analytics remain open. |
| Platform administration | Venue moderation, onboarding, metrics, name and accent are implemented. SaaS subscriptions, commissions, content moderation depth, complete branding controls, and internationalization remain open. |
| Developer tools | Role-restricted health and audits, worker heartbeat and a fixed denial for deletion are implemented. Sentry, OpenTelemetry, Prometheus/Grafana, generalized webhooks and backups dashboards, queue administration, and S3 asset upload remain open. |
| Release readiness | Conduct merchant sandbox verification, production-capacity and security review, independent accessibility testing, and deployment in the operator's own environment. The included load check is a local concurrency test. |
