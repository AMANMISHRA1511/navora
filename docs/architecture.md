# Architecture

```mermaid
flowchart LR
    Browser --> Web["Next.js App Router"]
    Android["Flutter app"] --> Web
    Web --> API["NestJS / Fastify"]
    Browser -- "Socket.IO via Next.js" --> API
    API --> DB[("PostgreSQL / PostGIS")]
    Razorpay -- "Signed captured-payment webhook" --> API
    Worker["BullMQ maintenance worker"] --> DB
    Redis[("Redis job scheduler")] --- Worker
```

`frontend/` serves public listings with server rendering and authenticated client workspaces with TanStack Query. The Next.js proxy forwards the session cookie and idempotency headers to the API. The API verifies authorization and incoming mutation origins. `backend/api/` separates customer, branch operations, platform, and real-time endpoints. `backend/worker/` runs BullMQ jobs and publishes committed state through the same database. The database schema and migrations live in `backend/database/`. The frontend and backend share API contracts in `shared/` and build into separate container images.

The UI shares forest, ivory, and copper design tokens, Instrument Serif display typography, and DM Sans body typography. The marketplace emphasizes discovery and imagery. The operational views use direct queues, inventory tables, and labeled state transitions. Native form controls and Radix dialogs support keyboard access.

## Relationships

```mermaid
erDiagram
    BUSINESS ||--o{ BRANCH : operates
    BUSINESS ||--o{ MEMBERSHIP : grants
    USER ||--o{ MEMBERSHIP : holds
    USER ||--o{ AUTH_SESSION : owns
    BRANCH ||--o{ MENU_ITEM : offers
    BRANCH ||--o{ DINING_TABLE : contains
    DINING_TABLE ||--o{ DINING_SESSION : opens
    DINING_SESSION ||--o{ TABLE_GUEST : hosts
    USER ||--o{ TABLE_GUEST : joins
    TABLE_GUEST ||--o{ WAITER_REQUEST : makes
    TABLE_GUEST o|--o{ ORDER : places
    USER ||--o{ ORDER : owns
    ORDER ||--o{ ORDER_ITEM : contains
    MENU_ITEM ||--o{ ORDER_ITEM : snapshots
    ORDER ||--o| KITCHEN_TICKET : creates
    ORDER ||--o| VOUCHER_REDEMPTION : uses
    VOUCHER ||--o{ VOUCHER_REDEMPTION : grants
    BRANCH ||--o{ ROOM_TYPE : offers
    ROOM_TYPE ||--o{ ROOM : classifies
    ROOM ||--o{ BOOKING : reserves
    USER ||--o{ BOOKING : owns
    ORDER o|--o{ PAYMENT : receives
    BOOKING o|--o{ PAYMENT : receives
    PAYMENT ||--o{ REFUND : returns
    BRANCH ||--o{ INVOICE : issues
    BRANCH ||--o{ SUPPORT_TICKET : handles
```

A Business is the tenant boundary. Branch membership limits operations further. Composite foreign keys tie referenced menu lines and rooms to their owning branch. The database schema and indexes are authoritative for relationship details. The application applies permission and ownership checks before every private operational query.

## Transaction design

- Branch-scoped PostgreSQL advisory locks serialize competing order, room, cash, and table mutations in one venue. Other branches can proceed concurrently.
- Inventory changes, voucher redemptions, and kitchen tickets commit with checkout. A database check rejects negative or over-reserved stock. Voucher availability is checked in the transaction.
- A GiST exclusion constraint disallows overlapping room ranges in active states. Intervals use inclusive arrival and exclusive departure. The worker releases abandoned holds.
- Write endpoints for checkouts, cash allocations, and cash refunds use per-user action and request keys. A reused key with different input returns a conflict.
- Verified gateway orders bind exact amounts in INR. A signed capture confirms an active hold. Late captures or mismatched values are recorded for review. Capture references have a uniqueness constraint.
- The transaction commits its state changes and outbox entries together. Events contain references and kinds. Clients re-fetch authorized resources on notification. An outbox offset supports reconnect and API replay. The offset assignment lock preserves committed offset visibility. The current Socket.IO implementation polls the outbox and re-checks sessions for each batch.
- Snapshotted amounts preserve historical billing. A cash refund records money returned after completion and is reported separately from gross invoices. Statutory invoice and credit note requirements depend on the operator and tax registration.
