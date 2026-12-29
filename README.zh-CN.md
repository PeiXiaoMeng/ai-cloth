# ai-cloth

[![codecov](https://codecov.io/gh/PeiXiaoMeng/ai-cloth/graph/badge.svg)](https://codecov.io/gh/PeiXiaoMeng/ai-cloth)

[English](./README.md) | [中文](./README.zh-CN.md)

## 🎬 演示视频

<div align="center">
  <video src="https://github.com/user-attachments/assets/8207d18b-b877-439e-ae4d-43efefe8dc78" width="100%" controls></video>
</div>

[Watch on YouTube](https://www.youtube.com/watch?v=1BvLeJZjBEA)

AI 虚拟试穿平台：基于 NestJS + Prisma + AI 图片生成的全栈实现，包含配额管理、图片处理管线和基于角色的后台管理。

## 项目结构

| 目录 | 说明 | 技术栈 |
|------|------|--------|
| [`client/`](./client) | 衣服商城微信小程序 | Taro + React + TypeScript |
| [`server/`](./server) | 后端 API 服务 | NestJS + Prisma + 阿里百炼（AI 试穿） |
| [`admin/`](./admin) | 管理后台 | Vite + React |

## 功能特性

- 基于 AI 图片生成的虚拟试穿（阿里百炼 DashScope）
- 衣服商城与商品管理
- 试穿配额管理
- 基于 JWT 的角色权限管理
- 图片上传与处理管线

## 开发路线（Roadmap）

> 当前版本：**v0.7.0（品类扩展与穿搭推荐）** — 版本变更记录见 [Releases](../../releases)。

- [x] **v0.1.0 — MVP**
  - 同步 AI 试穿、衣服商城、配额管理、角色后台

- [x] **v0.2.0 — 异步试穿（任务队列）**
  - 同步试穿 -> 异步任务管线：任务进入 **BullMQ** 队列（Redis）
  - 压测：并发行为验证、数据隔离与清理

- [x] **v0.3.0 — 商品搜索（Elasticsearch）**
  - 基于 **IK 分词器**的商品标题全文搜索、关键词高亮

- [x] **v0.4.0 — 自动化测试与 CI**
  - 使用 **Jest**单元测试，配置GitHub Actions流水线，PR时自动执行test

- [x] **v0.5.0 — Docker 容器化**
  - 多阶段构建 Dockerfile + docker-compose.yml：一条命令拉起 server + Redis + Elasticsearch，数据通过数据卷持久化

- [x] **v0.6.0 — AI 客服机器人**
  - 基于现有 API 的工具调用 Agent（商品搜索、配额查询、试穿记录）
  - ES kNN 向量语义搜索；会话记忆（Redis + SQLite）

- [x] **v0.7.0 — 品类扩展与穿搭推荐**
  - 服务端、管理后台、Elasticsearch 同步及小程序端新增**帽子**、**鞋子**品类
  - AI 客服支持语音输入（服务端 Qwen-ASR）
  - 穿搭灵感页：按品类驱动的两件式搭配（上衣+裤子、裤子+上衣、帽子+上衣、鞋子+裤子），可从 AI 客服跳转按钮进入

- [ ] **v0.8.0 — 订单与购物车（.NET）** *(规划中)*
  - API 网关后新增 ASP.NET Core 8 购物车/订单服务，独立数据库、共享 JWT
  - 详见[架构设计](./docs/design/order-cart-architecture.zh-CN.md)

## 快速开始

### 环境要求

- Node.js >= 18
- npm

### 1. 服务端（server）

#### 方式一：Docker（推荐）

在项目根目录执行：

```bash
cp .env.example .env   # 可选：配置密钥 / API Key
docker compose up -d --build
```

一条命令拉起 server + Redis + Elasticsearch，自动完成数据库迁移与首次 seed，API 地址：http://localhost:3000。

#### 方式二：本地启动（无 Docker）

先启动 Redis 和 Elasticsearch，再启动 server：

```bash
cd server
npm install

# 配置环境变量
cp .env.example .env   # 或手动创建 .env

# 数据库初始化（默认使用 SQLite，无需额外安装数据库）
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed

# 启动开发服务（默认：http://localhost:3000）
npm run start:dev
```

### 2. 管理后台（admin）

```bash
cd admin
npm install
npm run dev
```

### 3. 小程序端（client）

```bash
cd client
npm install
npm run dev:weapp
```

然后使用**微信开发者工具**打开编译产物（`dist/` 目录），并在 `client/project.config.json` 中配置你的 `appid`。

## 配置说明

服务端从 `server/.env` 读取环境变量（完整模板见 `.env.example`）：

| 变量 | 说明 |
|------|------|
| `DATABASE_URL` | Prisma 数据库连接字符串（默认 SQLite：`file:./dev.db`） |
| `PORT` | 服务端口（默认 `3000`） |
| `JWT_SECRET` | JWT 签名密钥 |
| `WX_APPID` / `WX_SECRET` | 微信小程序配置（用于 `wx.login` code 换 openid） |
| `WX_MOCK` | 开发调试模式：`true` 时跳过微信接口（用假 openid 登录），上线前必须改回 `false` |
| `DASHSCOPE_API_KEY` | 阿里百炼 API Key（用于 AI 试穿） |
| `DASHSCOPE_TRYON_MODEL` | 阿里百炼虚拟试穿模型 |
| `UPLOAD_DIR` | 上传/静态资源目录 |

> 注意：修改 `.env` 后需要重启服务才能生效。

## 许可证

详见 [LICENSE](./LICENSE)。
