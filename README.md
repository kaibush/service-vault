# Service Vault

轻量的个人服务资料库，用卡片集中保存各类服务的网址、账号、密码、分类、标签、Markdown 说明和截图。

默认公开地址：`https://v.ota.dpdns.org/`  
默认本机监听：`127.0.0.1:8088`  
默认安装目录：`/opt/service-vault`

## 架构与资源占用

- 后端：Go + Gin，所有业务接口位于 `/api/*`；
- 前端：React + TypeScript + Tailwind 4 + shadcn/ui（grok-iq 风格的顶栏 + 侧栏工作台）；
- 前端数据与表单：TanStack Query、React Hook Form、Zod；
- 数据库：SQLite WAL，限制为一个连接并将 SQLite 页面缓存控制为约 4 MiB；
- 生产运行：前端构建结果嵌入 Go 二进制，容器内没有 Python、Node、Nginx 或其他常驻进程；
- 容器内存上限：`128 MiB`，设计常驻目标约为 `25–50 MiB`，实际值取决于卡片数量和并发上传；
- 构建方式：在宿主机本地用 Go 和 Node 编译（前端嵌入静态二进制），Docker 最终镜像使用 `scratch` 只放二进制，以 UID/GID `65532` 非 root 用户运行。

Go 和 Node 只在宿主机本地构建时使用，不会进入最终镜像，也不会常驻占用服务器内存。为避免编译占满 CPU，部署脚本默认只用一半核心并以 `nice` 降低优先级，可用环境变量 `VAULT_BUILD_JOBS` 覆盖。

## 功能

- 仅有一个管理员，无用户名，使用管理密码登录；
- 服务卡片新增、查看、编辑、删除、收藏、搜索和分类筛选；
- 保存网址、账号、密码、分类和标签；
- Markdown 富文本说明，使用开源 md-editor-rt 编辑器，支持工具栏、分栏预览、目录、表格、列表、代码块和待办；
- 每个服务最多 10 张截图，支持 PNG、JPEG、GIF、WebP；
- 响应式顶栏 + 侧栏工作台，支持浅色 / 深色 / 跟随系统；
- 笔记工作区：左侧列表搜索与标签筛选，右侧实时编辑，已有笔记自动保存；
- 修改管理密码后，其他浏览器的旧会话立即失效；
- 登录失败限速、CSRF、安全 Cookie、CSP、禁止 iframe 和敏感响应不缓存；
- `/api/healthz` 健康检查。

## 数据加密

以下内容使用 AES-256-GCM 字段级加密后才写入磁盘：

- 服务账号；
- 服务密码；
- Markdown 详细备注；
- 所有截图文件。

服务名称、网址、分类和标签需要用于列表与搜索，因此保存在 SQLite 中但不做字段加密。不要把密码或令牌直接写入网址；应用也会拒绝带有 `user:password@host` 的 URL。

管理密码使用 bcrypt cost 12 单向哈希，无法从数据库中还原。密码不会随服务详情返回，只有点击“查看账号和密码”时才通过单独的受保护 POST 接口解密。

## 首次部署

需要服务器已经安装 Docker Engine、Docker Compose v2、OpenSSL、curl，以及本地编译所需的 Go（≥ 1.23）、Node.js 22 和 gcc（Ubuntu：`apt-get install build-essential`）。使用 root 终端执行：

```bash
bash /root/project/service-vault/deploy-service-vault.sh
```

脚本会：

- 在宿主机本地构建前端，并把产物嵌入 Go 二进制；
- 在宿主机本地静态编译 Go 二进制（`gcc` 静态链接，可直接在 scratch 镜像中运行）；
- 编译默认只使用一半 CPU 核心并以 `nice` 降低优先级，避免占满服务器（可用 `VAULT_BUILD_JOBS` 覆盖并行度）；
- 首次运行时随机生成主密钥、会话密钥和初始化令牌；
- 将秘密保存到 `/opt/service-vault/.env`，权限设置为 `0600`，不会输出秘密内容；
- 创建 `/opt/service-vault/data` 并设置容器用户权限；
- 把编译好的二进制和 CA 证书打进 scratch 运行镜像（容器构建只做 COPY，很快）；
- 启动仅绑定 `127.0.0.1:8088` 的容器；
- 等待健康检查成功。

容器内不再安装或运行 Go、Node，编译全部在宿主机完成。第一次构建需要访问 Go 模块代理和 npm registry 下载构建依赖。

### 首次登录

Service Vault 没有默认管理密码，也没有用户名。第一次打开页面时，需要初始化令牌并由你设置管理密码。

只在 root 终端查看初始化令牌：

```bash
sed -n 's/^VAULT_SETUP_TOKEN=//p' /opt/service-vault/.env
```

随后访问：

```text
https://v.ota.dpdns.org/
```

输入初始化令牌，并设置至少 12 个字符的管理密码。初始化完成后，令牌继续保存在 `.env` 中作为部署资料，但网页不会再次接受初始化。

## Cloudflare DNS 与 Caddy

在 Cloudflare 的 `ota.dpdns.org` 区域添加：

| 类型 | 名称 | 内容 | 初次部署代理状态 |
|---|---|---|---|
| `A` | `vault` | VPS 公网 IPv4 | 仅 DNS（灰色云） |

如服务器有固定 IPv6，也可以另加 `AAAA`。Caddy 成功签发证书并确认 HTTPS 可访问后，再开启 Cloudflare 橙色云。SSL/TLS 模式使用“完全（严格）”。

项目已经把以下配置写入 `/root/project/caddy/Caddyfile.ota-services`：

```caddyfile
v.ota.dpdns.org {
    encode zstd gzip
    reverse_proxy 127.0.0.1:8088
}
```

部署或更新 Caddy：

```bash
bash /root/project/caddy/deploy-ota-services.sh
```

验证：

```bash
curl -fsS http://127.0.0.1:8088/api/healthz
curl -I https://v.ota.dpdns.org/
```

## 账号、密码和密钥位置

| 信息 | 位置或说明 |
|---|---|
| 管理用户名 | 没有用户名，登录页只输入管理密码 |
| 管理密码 | 首次初始化时由你设置；数据库只保存 bcrypt 哈希，无法查看原密码 |
| 初始化令牌 | `/opt/service-vault/.env` 中的 `VAULT_SETUP_TOKEN` |
| 数据主密钥 | `/opt/service-vault/.env` 中的 `VAULT_MASTER_KEY_HEX` |
| 会话签名密钥 | `/opt/service-vault/.env` 中的 `VAULT_SESSION_SECRET_HEX` |
| SQLite 数据库 | `/opt/service-vault/data/vault.db` |
| 加密截图 | `/opt/service-vault/data/screenshots/*.bin` |

不要把 `.env` 发到聊天、截图、Git 仓库或公开日志中。`VAULT_MASTER_KEY_HEX` 丢失后，已有账号、密码、备注和截图无法恢复。

### 忘记管理密码

在服务器的交互式 root 终端执行：

```bash
cd /opt/service-vault
docker compose exec -it service-vault /service-vault reset-password
```

终端会隐藏输入的新密码。重置完成后所有旧登录会话都会退出，服务卡片和截图不会被删除。

## 日常管理

查看状态、日志和内存：

```bash
cd /opt/service-vault
docker compose ps
docker compose logs --tail=100 service-vault
docker stats --no-stream service-vault
```

重启：

```bash
cd /opt/service-vault
docker compose restart service-vault
```

停止和启动：

```bash
cd /opt/service-vault
docker compose stop
docker compose start
```

## 更新

将新版项目文件放回 `/root/project/service-vault` 后执行：

```bash
bash /root/project/service-vault/update-service-vault.sh
```

更新脚本会保留 `/opt/service-vault/.env` 和 `/opt/service-vault/data`，重新构建镜像并进行健康检查。

## 备份与恢复

`.env` 和 `data` 必须成对备份。最稳妥的方式是短暂停止容器：

```bash
cd /opt/service-vault
docker compose stop
tar -C /opt/service-vault -czf "/root/service-vault-backup-$(date +%Y%m%d-%H%M%S).tar.gz" .env data
docker compose start
```

备份文件同时包含解密主密钥，必须像 root 密码一样保护。

恢复到新服务器：

```bash
mkdir -p /opt/service-vault
tar -C /opt/service-vault -xzf /root/service-vault-backup-时间戳.tar.gz
chown -R 65532:65532 /opt/service-vault/data
chmod 0600 /opt/service-vault/.env
chmod 0700 /opt/service-vault/data
```

然后放置项目源码并重新执行部署脚本。不要重新生成 `.env`，否则旧数据无法解密。

## 配置项

| 环境变量 | 默认值 | 说明 |
|---|---:|---|
| `VAULT_MASTER_KEY_HEX` | 必填 | 32 随机字节的十六进制主密钥 |
| `VAULT_SESSION_SECRET_HEX` | 必填 | 32 随机字节的十六进制会话/CSRF 密钥 |
| `VAULT_SETUP_TOKEN` | 必填 | 至少 24 字符的首次初始化令牌 |
| `VAULT_ADDRESS` | `:8088` | 容器内监听地址 |
| `VAULT_DATA_DIR` | `/data` | 数据目录 |
| `VAULT_COOKIE_SECURE` | `true` | HTTPS 环境必须保持为 `true` |
| `VAULT_MAX_UPLOAD_MB` | `8` | 单张截图上限，可设 1–25 MiB |

## 本地开发

后端最低要求 Go 1.23（建议 1.25），前端要求 Node.js 22：

```bash
cd /root/project/service-vault/frontend
npm install
npm run dev
```

另一个终端生成本地环境变量并启动后端：

```bash
cd /root/project/service-vault
export VAULT_MASTER_KEY_HEX="$(openssl rand -hex 32)"
export VAULT_SESSION_SECRET_HEX="$(openssl rand -hex 32)"
export VAULT_SETUP_TOKEN="$(openssl rand -hex 24)"
export VAULT_DATA_DIR=/tmp/service-vault-dev-data
export VAULT_COOKIE_SECURE=false
go run ./cmd/service-vault
```

Vite 的 `/api` 会代理到 `127.0.0.1:8088`。生产环境不运行 Vite。

## 测试

```bash
cd /root/project/service-vault
go mod tidy
go test ./...

cd frontend
npm install
npm run typecheck
npm run build
```

后端测试覆盖首次初始化、CSRF、凭据加密、截图加密与读取，以及修改密码后旧会话失效。
部署脚本会先在宿主机执行 `go mod tidy` 生成完整的依赖校验信息并运行测试，再静态编译二进制；项目不依赖预先提交的 `go.sum`。`docker compose build` 此时只把编译好的二进制 COPY 进 `scratch` 镜像，不在容器内编译。
