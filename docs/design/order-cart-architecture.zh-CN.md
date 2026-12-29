# 订单与购物车服务（下一期）— 整体架构

> 英文版本：[order-cart-architecture.md](./order-cart-architecture.md)

## 1. 目标与范围

为 ai-cloth 增加**购物车**与**订单管理**功能，新增的服务端采用 **.NET（ASP.NET Core 8）** 实现。

定位是**在 API 网关之后增量新增一个服务**，而不是重写成「中台」：

- 现有 NestJS 服务继续负责认证、商品、搜索、虚拟试穿、AI 客服、搭配推荐。
- 新增 ASP.NET Core 8 服务负责购物车与订单，使用**独立数据库**。
- 两个服务共享同一套 JWT，由网关按路径分流。

本期非目标：库存扣减、优惠券/促销、自动退款、多渠道订单履约。另有两项待定决策（见第 7 节）。

## 2. 现有基线

| 层 | 当前实现 |
|---|---|
| 小程序 | Taro（`client/`） |
| 管理后台 | React（`admin/`） |
| 后端 | NestJS（`server/`）—— `Auth`、`Items`、`Search`、`Tryon`、`Settings`、`Admin`、`Agent`、`Outfit` |
| 数据库 | SQLite via Prisma（`server/prisma/schema.prisma`）：`User`、`ClothingItem`、`TryOnRecord`、`ItemIndexOutbox`、`Setting` |
| 搜索 | Elasticsearch（派生只读模型，通过 outbox 同步） |
| 缓存 / 队列 | Redis（聊天历史、每日计数、试穿任务队列、BullMQ 索引 worker） |
| 认证 | JWT，使用 `JWT_SECRET` 签名（HS256），payload `{ sub: userId, openid }`，有效期 `7d`（`server/src/auth/auth.service.ts`、`auth.module.ts`） |
| 外部服务 | 微信 `jscode2session`、DashScope / Kolors |

## 3. 整体架构图

```mermaid
flowchart TB
  subgraph Clients[客户端层]
    WX[微信小程序 · Taro client]
    ADMIN[管理后台 · React admin]
  end

  subgraph Edge[接入层]
    GW[API 网关 · YARP / Nginx<br/>统一 JWT 校验 + 路由分流 + 透传 X-User-Id]
  end

  subgraph Services[业务服务层]
    NEST[NestJS 服务 · 现有<br/>认证 / 商品 / 搜索 / 试穿 / AI客服 / 搭配]
    DOTNET[ASP.NET Core 8 · 新增<br/>购物车 & 订单服务]
  end

  subgraph Data[数据层]
    SQLITE[(SQLite · Prisma<br/>User / ClothingItem / TryOnRecord)]
    ES[(Elasticsearch<br/>商品搜索)]
    REDIS[(Redis<br/>缓存 / 聊天历史 / 任务队列)]
    ORDERDB[(SQL Server / PostgreSQL · 新增<br/>Cart / CartItem / Order / OrderItem)]
  end

  subgraph External[外部服务]
    WXAPI[微信 jscode2session / 微信支付]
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
  DOTNET -->|"内部 HTTP 拉取商品快照"| NEST
  DOTNET -->|"JSAPI 下单 / 支付回调"| WXAPI
```

网关路由规则：

| 路径前缀 | 上游服务 |
|---|---|
| `/auth`、`/items`、`/search`、`/try-on`、`/agent`、`/outfit`、`/settings`、`/static` | NestJS（`:3000`） |
| `/cart`、`/orders`、`/payments` | ASP.NET Core 8（`:5000`） |

## 4. .NET 服务内部分层

```mermaid
flowchart LR
  API[API 层<br/>Controllers / Minimal API<br/>JWT 鉴权 + 幂等键 + 参数校验]
  APP[Application 层<br/>CartService / OrderService<br/>领域事件]
  DOMAIN[Domain 层<br/>Cart / Order / OrderItem<br/>订单状态机]
  INFRA[Infrastructure 层<br/>EF Core / Redis / Outbox / NestJS HTTP Client]
  API --> APP --> DOMAIN
  APP --> INFRA
  INFRA --> ORDERDB[(订单库)]
```

### 订单状态机

```mermaid
stateDiagram-v2
  [*] --> CREATED: 下单
  CREATED --> PAID: 支付回调
  CREATED --> CANCELLED: 用户取消 / 超时
  PAID --> SHIPPED: 发货
  PAID --> REFUNDED: 退款
  SHIPPED --> COMPLETED: 确认收货
  COMPLETED --> [*]
  CANCELLED --> [*]
  REFUNDED --> [*]
```

## 5. 关键集成决策

| 议题 | 方案 | 理由 |
|---|---|---|
| 认证 | 共享 `JWT_SECRET`（HS256，`{ sub: userId, openid }`）。网关统一验签并透传 `X-User-Id`；.NET 服务也直接校验签名。 | 客户端登录流程（`/auth/login`）零改动，两个服务信任同一 token。 |
| 数据库 | .NET 独立关系库（SQL Server 或 PostgreSQL）+ EF Core，不复用 NestJS 的 SQLite。 | 订单需要 ACID 事务与并发写入，SQLite 不适合。 |
| 商品数据 | 下单时内部调用 NestJS 拉取商品，并将 `title / price / image` **快照**进 `OrderItem`。 | 历史订单不受商品改名/下架影响，避免跨库 JOIN。 |
| 购物车 | 按 `userId` 落库到订单库，热购物车用 Redis 缓存。 | 持久化、实现简单，Redis 降低读压力。 |
| 幂等 | `orderNo` 唯一 + `POST /orders` 要求客户端传入幂等键请求头。 | 防止移动端弱网重试导致重复下单。 |
| 支付 | 预留微信支付 JSAPI，回调验签且幂等；第一期可先 mock。 | 接口尽早定型，真实支付后续可接入。 |
| 一致性 | Outbox 表记录订单事件，经 Redis Stream / RabbitMQ 发布，供通知等下游消费。 | 避免跨服务双写失败。 |

## 6. 规划中的 API

| 方法 | 路径 | 用途 |
|---|---|---|
| `GET` | `/cart` | 获取当前用户购物车 |
| `POST` | `/cart/items` | 添加商品（带数量） |
| `PATCH` | `/cart/items/{itemId}` | 修改数量 |
| `DELETE` | `/cart/items/{itemId}` | 移除商品 |
| `POST` | `/orders` | 从购物车下单（需幂等键） |
| `GET` | `/orders` | 订单列表 |
| `GET` | `/orders/{id}` | 订单详情 |
| `POST` | `/orders/{id}/pay` | 发起支付（返回 JSAPI 参数） |
| `POST` | `/orders/{id}/cancel` | 取消未支付订单 |
| `POST` | `/payments/wechat/callback` | 微信支付回调 |

## 7. 待定决策

1. **订单库选型**：SQL Server 还是 PostgreSQL（EF Core 均支持，按部署偏好选择）。
2. **第一期支付**：接入真实微信支付，还是先走 mock 流程。
