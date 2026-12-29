# ai-cloth

[![codecov](https://codecov.io/gh/PeiXiaoMeng/ai-cloth/graph/badge.svg)](https://codecov.io/gh/PeiXiaoMeng/ai-cloth)

[English](./README.md) | [中文](./README.zh-CN.md)

## 🎬 Demo

<div align="center">
  <video src="https://github.com/user-attachments/assets/8207d18b-b877-439e-ae4d-43efefe8dc78" width="100%" controls></video>
</div>

[Watch on YouTube](https://www.youtube.com/watch?v=1BvLeJZjBEA)

AI-powered virtual try-on platform: full-stack implementation with NestJS + Prisma + AI image generation, featuring quota management, image pipelines and role-based admin.

## Project Structure

| Directory | Description | Tech Stack |
|-----------|-------------|------------|
| [`client/`](./client) | WeChat Mini-Program for the clothing mall | Taro + React + TypeScript |
| [`server/`](./server) | Backend API server | NestJS + Prisma + DashScope (AI try-on) |
| [`admin/`](./admin) | Admin dashboard | Vite + React |

## Features

- Virtual try-on powered by AI image generation (DashScope)
- Clothing mall with item management
- Quota management for try-on usage
- Role-based admin with JWT authentication
- Image upload & pipeline management

## Roadmap

> Current version: **v0.7.0 (Categories & Outfit Ideas)** — see [Releases](../../releases) for the changelog.

- [x] **v0.1.0 — MVP**
  - Synchronous AI try-on, clothing mall, quota management, role-based admin

- [x] **v0.2.0 — Async try-on (task queue)**
  - Replaced synchronous try-on with an async task pipeline: jobs are queued in **BullMQ** (Redis)
  - Load-Test Concurrency Verification, Data Isolation & Cleanup

- [x] **v0.3.0 — Item search (Elasticsearch)**
  - Full-text search over item titles with the **IK analyzer** (Chinese-aware tokenization), with keyword highlighting

- [x] **v0.4.0 — Automated tests & CI**
  - Use Jest for unit testing and set up a GitHub Actions pipeline that runs tests automatically on every pull request.

- [x] **v0.5.0 — Docker**
  - Multi-stage Dockerfile + docker-compose.yml: one command brings up server + Redis + Elasticsearch with data persisted in volumes

- [x] **v0.6.0 — AI customer service bot**
  - Tool-calling agent over existing APIs (item search, quota lookup, try-on history)
  - Semantic search with ES kNN vectors; conversation memory (Redis + SQLite)

- [x] **v0.7.0 — Categories & outfit ideas**
  - Added **Hats** and **Shoes** categories across server, admin, Elasticsearch sync, and mini-program
  - Voice input in AI chat via server-side Qwen-ASR
  - Outfit ideas page: category-driven 2-piece pairings (`Tops+Bottoms`, `Bottoms+Tops`, `Hats+Tops`, `Shoes+Bottoms`), reachable from AI chat jump chips

- [ ] **v0.8.0 — Orders & Cart (.NET)** *(planned)*
  - New ASP.NET Core 8 cart/order service behind an API gateway, with its own DB and shared JWT
  - See [architecture design](./docs/design/order-cart-architecture.md)

## Getting Started

### Prerequisites

- Node.js >= 18
- npm

### 1. Server

#### Mode 1: Docker (recommended)

From the repository root:

```bash
cp .env.example .env   # optional: set secrets / API keys
docker compose up -d --build
```

One command starts server + Redis + Elasticsearch, applies DB migrations and seeds sample data on first boot. API: http://localhost:3000.

#### Mode 2: Local (no Docker)

Start Redis and Elasticsearch first, then the server:

```bash
cd server
npm install

# Configure environment
cp .env.example .env   # or create .env manually

# Database setup (SQLite by default, no extra installation needed)
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed

# Start dev server (default: http://localhost:3000)
npm run start:dev
```

### 2. Admin Dashboard (admin)

```bash
cd webapp
npm install
npm run dev
```

### 3. Mini-Program (client)

```bash
cd client
npm install
npm run dev:weapp
```

Then open the project in **WeChat DevTools** (import the generated `dist/` output) and configure your `appid` in `client/project.config.json`.

## Configuration

The server reads the following environment variables from `server/.env` (see `.env.example` for a full template):

| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | Prisma database connection string (SQLite by default: `file:./dev.db`) |
| `PORT` | Server port (default: `3000`) |
| `JWT_SECRET` | Secret key for JWT signing |
| `WX_APPID` / `WX_SECRET` | WeChat Mini-Program credentials (for `wx.login` code-to-openid exchange) |
| `WX_MOCK` | Dev debug mode: skip WeChat API and use a fake openid; must be `false` in production |
| `DASHSCOPE_API_KEY` | DashScope API key for AI try-on |
| `DASHSCOPE_TRYON_MODEL` | DashScope virtual try-on model name |
| `UPLOAD_DIR` | Upload / static assets directory |

> Note: changes to `.env` take effect after restarting the server.

## License

See [LICENSE](./LICENSE).
