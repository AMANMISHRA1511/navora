# Deployment and operations

## Environments

Use `.env.example` for local development, `.env.staging.example` for staging, and `.env.production.example` for production. Use separate databases, Redis instances, secrets, and gateway accounts for each hosted environment. Compose development ports bind to loopback. Disable the demo sign-in, seed, and OpenAPI UI on a public environment. Enable secure cookies and set the public site origin in `WEB_ORIGINS`.

Build the shared image with the correct `API_INTERNAL_URL` build argument. Next.js builds its Socket.IO rewrite at build time. The running Next.js server uses the same variable for REST forwarding. The API and worker can run as persistent services on a Docker host. PostgreSQL must allow the `postgis` and `btree_gist` extensions. BullMQ needs Redis with an appropriate non-evicting queue configuration. Run migrations as a release task before starting application replicas.

For Razorpay, deliver the `payment.captured` event to the API route `POST /webhooks/razorpay`. Keep the gateway API secret and webhook signature secret in the hosting secret manager. The route verifies the signature against the original body. Reconcile payments flagged for review against the provider before returning cash or refunding at the provider. The application records branch cash refunds locally and has no automated gateway refund workflow.

When a registry proxy requires a custom certificate authority, supply it as a build secret.
```bash
docker build --secret id=registry_ca,src=/path/to/organization-ca.pem -t aurevia-hospitality:local .
docker compose up --no-build --wait
```

## Observability and access

- Check `GET /health` for API database reachability and whether gateway variables are configured.
- Check the developer console for worker heartbeat, outbox count, database round trip, audit events, incidents, and flagged captures. An active worker heartbeat indicates successful maintenance in the preceding 30 seconds.
- Access `/docs` on a development API for the OpenAPI route index. Browser mutations use the `X-Aurevia-Client: 1` header and cookie, and some routes also require `Idempotency-Key`.
- Run staff access with narrowly scoped memberships. Provision initial platform accounts through an audited operations process. When fronting the service with multiple replicas, configure external rate limiting and alerts to complement the instance-local auth limits.
- Monitor API latency, PostgreSQL lock wait and connection usage, disk usage, queue state, and capture review counts through the hosting provider. The included developer console is a basic operational view.

## Backup and restore

These commands create and restore a Compose development backup using the PostgreSQL tools.

```bash
docker compose exec -T db pg_dump -U aurevia -d aurevia -Fc > aurevia-backup.dump
docker compose exec -T db createdb -U aurevia aurevia_restore_check
docker compose exec -T db pg_restore --exit-on-error -U aurevia -d aurevia_restore_check < aurevia-backup.dump
```

Check both business records and accounting balances before using any restore. For production, use a managed point-in-time recovery policy and regular encrypted off-site backups. Practice restoring into an isolated database to verify extensions, migrations, and application functionality. Do not send webhook traffic to a restored test instance. The supported Redis jobs are repeatable and the scheduler registers them on startup. Financial state and outbox history live in PostgreSQL.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Sign-in only works by API | Match `WEB_ORIGINS` with the exact scheme and hostname used to open Next.js. Confirm cookie security matches the local or HTTPS environment. |
| Empty local marketplace | Run the development seed after migrations. Check API and Next.js health. |
| Socket reconnects constantly | Confirm the proxy passes the Socket.IO upgrade, the API origin is allowed, and the Next.js rewrite targets the correct API hostname. |
| Room holds linger | Verify worker heartbeat, redis connectivity, and PostgreSQL credentials. The availability transaction also expires stale holds before assigning a room. |
| Payments remain pending | Confirm capture webhooks reach the API, signature verification uses the Razorpay webhook secret, and the amount and currency match. |
| Prisma reports a missing extension | Run migrations as a role permitted to install `postgis` and `btree_gist`, or enable those extensions before migration. |
