# FoxCoding Console

新站点推荐：[自动部署项目和 MySQL](DEPLOY-AUTO-MYSQL.md)，运行 `bash scripts/deploy.sh --fresh-mysql` 自动建库、生成密码及配置权限。日常操作使用 `bash scripts/compose.sh`，备份使用 `bash scripts/backup.sh`。

## 服务器更新（自带 MySQL 部署）

在 `/opt/ace-api` 更新服务器时，使用项目脚本加载 `.env.mysql` 和 `docker-compose.mysql.yml`：

```bash
cd /opt/ace-api
git pull --ff-only origin main
bash scripts/deploy.sh --build
```

查看状态或日志也使用 `bash scripts/compose.sh ps`、`bash scripts/compose.sh logs --tail=100 mysql new-api`。**不要**用 `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d` 更新自带 MySQL 部署；这会漏加载 MySQL 配置，导致 `mysql` 显示为 orphan，后端可能连到错误的数据库。也不要用 `--remove-orphans`、`--fresh-mysql` 或 `down -v` 清理现有数据库/数据卷。脚本会复用现有 `.env.mysql` 和数据库卷；如果缺少凭据文件会停止提示，不要重新生成密码。

本地直接使用 Docker Compose 时，后端会把未显式配置的会话/加密密钥首次生成并保存在 `new_api_data` 持久卷中，重建或重启不会让浏览器会话失效。不要用 `docker compose down -v` 删除该卷。生产部署仍应在 `.env` 中配置固定的 `SESSION_SECRET` 和 `CRYPTO_SECRET`。

Linux 宝塔域名、HTTPS 和传统 SQLite 部署：[部署文档](DEPLOY-BAOTA.md)。自动 MySQL 部署由脚本加载所需的全部 Compose 文件。

数据库默认使用 SQLite；连接宝塔已安装的 MySQL 时，在根目录 `.env` 配置 `SQL_DSN`，参见[MySQL 部署步骤](DEPLOY-MYSQL.md)。生产配置已提供 Linux 宿主机访问地址 `host.docker.internal`，不需要另外安装 MySQL 容器。

FoxCoding Console is a custom React/Vite customer-facing frontend. This workspace also contains a full [New API](https://github.com/QuantumNous/new-api) source clone in `new-api-upstream`; its Go service is the backend, and its native console remains the admin UI. No other project's New API container is used.

## Run the workspace stack

Build and start the New API source clone and FoxCoding frontend together:

```bash
docker compose up -d --build
```

Open `http://localhost:8088/` for the whole application. FoxCoding pages and New API's setup wizard, native admin console, static assets, and API are routed through this single port. Complete the New API setup wizard at `http://localhost:8088/setup` before registering or signing in on the customer frontend. `/admin` in FoxCoding opens the native New API user-management page at `/users`.

The reverse proxy sends `/api`, `/v1`, `/v1beta`, New API routes, and New API assets to the `new-api` Compose service. By default, New API uses SQLite persisted in the `new_api_data` volume. Set `SQL_DSN` in the root `.env` to connect an existing MySQL database; production Compose maps `host.docker.internal` to the Linux host gateway. The backend is not published on a separate host port; the unrelated service on port 3000 is not used or modified.

## Frontend development

```bash
npm install
npm run dev
```

The Vite proxy targets the running same-origin stack at `http://127.0.0.1:8088` by default. Override `NEW_API_TARGET` in `.env` if needed. Set `VITE_NEW_API_CONSOLE_URL` only when the New API console is hosted on another origin.

## Connected functionality

User workspace:

- New API login, registration, session refresh, logout, and current-user data.
- Account quota, usage statistics, usage logs, API token creation/status/delete.
- Account model directory and subscription plans.
- Redemption and balance subscription purchase flows.

Admin workspace:

- `/admin` opens the native New API web console. User, channel, model, quota, redemption, subscription, system, and audit administration remain entirely in New API's own UI and backend.
- Set `VITE_NEW_API_CONSOLE_URL` at build time only when the New API console is hosted on a different origin.

## Icon attribution

The frontend icon set uses Solar Icons Bold Duotone by 480 Design, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). A visible credit is included in the public-home footer.
