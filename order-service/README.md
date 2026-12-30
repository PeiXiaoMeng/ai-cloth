# OrderService (.NET 8)

ASP.NET Core 8 Cart & Order service for ai-cloth — see [architecture design](../docs/design/order-cart-architecture.md).

## Layers

| Project | Responsibility |
|---|---|
| `OrderService.Domain` | Entities (`Cart`, `CartItem`, `Order`, `OrderItem`, `OutboxEvent`) and order state machine |
| `OrderService.Application` | `CartService`, `OrderService`, abstractions (`IOrderDbContext`, `ICatalogClient`) |
| `OrderService.Infrastructure` | EF Core `OrderDbContext`, `NestCatalogClient` (HTTP to NestJS) |
| `OrderService.Api` | JWT auth, controllers, Swagger, DI wiring |

## Run locally

Requires .NET 8 SDK and the existing NestJS server on `http://localhost:3000` (for item snapshots).

```bash
cd order-service
dotnet restore OrderService.sln
dotnet run --project src/OrderService.Api
```

API: `http://localhost:5000` (Swagger in Development at `/swagger`, health at `/health`).
**Built-in DB viewer: `http://localhost:5000/db`** — a read-only web UI (like Prisma Studio) to browse the SQLite tables/rows; it also opens automatically in your browser on startup. Controlled by `DbViewer:Enabled` (default `true`) and `DbViewer:OpenBrowser` (default `true`) in `appsettings.json`; the backing API (`/db/api/tables`, `/db/api/rows?table=...`) whitelists table names against the EF model and is read-only. Disable `DbViewer:Enabled` in production.
Set `Jwt__Secret` to the same `JWT_SECRET` as the NestJS server, and `Services__NestBaseUrl` to its URL. A secret shorter than 32 bytes is right-padded with `0x00` to satisfy .NET's HS256 minimum key size while staying signature-compatible with NestJS's `jsonwebtoken`.

## Implemented endpoints (phase 1)

- `GET /cart`, `POST /cart/items`, `PATCH /cart/items/{itemId}`, `DELETE /cart/items/{itemId}`
- `POST /orders` (requires `Idempotency-Key` header), `GET /orders`, `GET /orders/{id}`
- `POST /orders/{id}/cancel`, `POST /orders/{id}/pay` (mock payment)

All endpoints require `Authorization: Bearer <JWT>` signed with the shared secret (`sub` = userId).

## Notes / TODO

- Uses SQLite + `EnsureCreated()` for local dev; switch to PostgreSQL / SQL Server + EF Core migrations for production.
- Catalog has no `price` column yet; `UnitPrice` resolves to `0` until pricing is added to the catalog.
- Payment is mocked; WeChat Pay JSAPI + verified callback comes next.
- Outbox events are persisted in the same transaction; a publisher to Redis Stream / RabbitMQ is not yet implemented.
