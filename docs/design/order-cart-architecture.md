# Order & Cart Service (Next Iteration) — Architecture

> Companion Chinese version: [order-cart-architecture.zh-CN.md](./order-cart-architecture.zh-CN.md)

## 1. Goals & Scope

Add **shopping cart** and **order management** to ai-cloth, with the new server side implemented in **.NET (ASP.NET Core 8)**.

This is an **incremental addition behind an API gateway**, not a "middle-platform" rewrite:

- The existing NestJS service keeps ownership of auth, items, search, virtual try-on, AI chat, and outfit ideas.
- A new ASP.NET Core 8 service owns cart & orders, with its **own database**.
- Both services share the same JWT and are fronted by a gateway that routes by path.

Non-goals for this iteration: inventory deduction, coupons/promotions, refunds automation, multi-channel order fulfillment. Two decisions are still open (see §7).

## 2. Existing Baseline

| Layer | Current implementation |
|---|---|
| Mini-program | Taro (`client/`) |
| Admin dashboard | React (`admin/`) |
| Backend | NestJS (`server/`) — `Auth`, `Items`, `Search`, `Tryon`, `Settings`, `Admin`, `Agent`, `Outfit` |
| Database | SQLite via Prisma (`server/prisma/schema.prisma`): `User`, `ClothingItem`, `TryOnRecord`, `ItemIndexOutbox`, `Setting` |
| Search | Elasticsearch (derived read model, synced via outbox) |
| Cache / Queue | Redis (chat history, daily counters, try-on task queue, BullMQ index worker) |
| Auth | JWT signed with `JWT_SECRET` (HS256), payload `{ sub: userId, openid }`, expires in `7d` (`server/src/auth/auth.service.ts`, `auth.module.ts`) |
| External | WeChat `jscode2session`, DashScope / Kolors |

## 3. Overall Architecture

```mermaid
flowchart TB
  subgraph Clients[Client Layer]
    WX[WeChat Mini-Program<br/>Taro client]
    ADMIN[Admin Dashboard<br/>React admin]
  end

  subgraph Edge[Edge Layer]
    GW[API Gateway · YARP / Nginx<br/>central JWT validation + path routing + X-User-Id forwarding]
  end

  subgraph Services[Service Layer]
    NEST[NestJS Service · existing<br/>auth / items / search / try-on / agent / outfit]
    DOTNET[ASP.NET Core 8 · new<br/>Cart & Order Service]
  end

  subgraph Data[Data Layer]
    SQLITE[(SQLite · Prisma<br/>User / ClothingItem / TryOnRecord)]
    ES[(Elasticsearch<br/>item search)]
    REDIS[(Redis<br/>cache / chat history / task queue)]
    ORDERDB[(SQL Server / PostgreSQL · new<br/>Cart / CartItem / Order / OrderItem)]
  end

  subgraph External[External Services]
    WXAPI[WeChat jscode2session / WeChat Pay]
    LLM[DashScope / Kolors]
  end

  WX --> GW
  ADMIN --> GW
  GW -->|"/auth /items /search<br/>/try-on /agent /outfit"| NEST
  GW -->|"/cart /orders"| DOTNET

  NEST --> SQLITE
  NEST --> ES
  NEST --> REDIS
  NEST --> WXAPI
  NEST --> LLM

  DOTNET --> ORDERDB
  DOTNET --> REDIS
  DOTNET -->|"internal HTTP: item snapshot"| NEST
  DOTNET -->|"JSAPI order / pay callback"| WXAPI
```

Routing rules at the gateway:

| Path prefix | Upstream |
|---|---|
| `/auth`, `/items`, `/search`, `/try-on`, `/agent`, `/outfit`, `/settings`, `/static` | NestJS (`:3000`) |
| `/cart`, `/orders`, `/payments` | ASP.NET Core 8 (`:5000`) |

## 4. .NET Service Internal Layers

```mermaid
flowchart LR
  API[API Layer<br/>Controllers / Minimal API<br/>JWT auth + idempotency key + validation]
  APP[Application Layer<br/>CartService / OrderService<br/>domain events]
  DOMAIN[Domain Layer<br/>Cart / Order / OrderItem<br/>order state machine]
  INFRA[Infrastructure Layer<br/>EF Core / Redis / Outbox / NestJS HTTP client]
  API --> APP --> DOMAIN
  APP --> INFRA
  INFRA --> ORDERDB[(Order DB)]
```

### Order state machine

```mermaid
stateDiagram-v2
  [*] --> CREATED: place order
  CREATED --> PAID: payment callback
  CREATED --> CANCELLED: user cancel / timeout
  PAID --> SHIPPED: fulfilment
  PAID --> REFUNDED: refund
  SHIPPED --> COMPLETED: confirm receipt
  COMPLETED --> [*]
  CANCELLED --> [*]
  REFUNDED --> [*]
```

## 5. Key Integration Decisions

| Topic | Decision | Rationale |
|---|---|---|
| Authentication | Share `JWT_SECRET` (HS256, `{ sub: userId, openid }`). Gateway validates once and forwards `X-User-Id` to the .NET service; .NET also validates the signature directly. | Client login flow (`/auth/login`) is unchanged; both services trust the same token. |
| Database | New .NET-owned relational DB (SQL Server or PostgreSQL) + EF Core. Does **not** reuse NestJS's SQLite. | Orders need ACID transactions and concurrent writes; SQLite is not a fit. |
| Item data | On order creation, call NestJS internally to fetch item details and **snapshot** `title / price / image` into `OrderItem`. | Historical orders stay stable when items are renamed/removed; avoids cross-DB joins. |
| Cart | Persist per `userId` in the order DB, with a Redis cache for hot carts. | Durable and simple; Redis reduces read load. |
| Idempotency | Unique `orderNo` + client-supplied idempotency key header on `POST /orders`. | Prevents duplicate orders on retries / flaky mobile networks. |
| Payment | Reserve WeChat Pay JSAPI integration; callback verifies signature and is idempotent. Can be mocked in phase 1. | Interface is fixed early; real payment can be enabled later. |
| Consistency | Outbox table records order events, published via Redis Stream / RabbitMQ for notifications and downstream consumers. | Avoids failed cross-service dual writes. |

## 6. Proposed API Surface

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/cart` | Get current user's cart |
| `POST` | `/cart/items` | Add an item (with quantity) |
| `PATCH` | `/cart/items/{itemId}` | Update quantity |
| `DELETE` | `/cart/items/{itemId}` | Remove an item |
| `POST` | `/orders` | Create order from cart (idempotency key required) |
| `GET` | `/orders` | List current user's orders |
| `GET` | `/orders/{id}` | Order detail |
| `POST` | `/orders/{id}/pay` | Initiate payment (returns JSAPI params) |
| `POST` | `/orders/{id}/cancel` | Cancel an unpaid order |
| `POST` | `/payments/wechat/callback` | WeChat Pay callback |

## 7. Open Decisions

1. **Order DB engine**: SQL Server vs PostgreSQL (both supported by EF Core; pick per deployment preference).
2. **Payment in phase 1**: real WeChat Pay integration or mock flow.
