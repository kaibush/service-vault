# Service Vault

个人服务与知识工作空间，集中管理服务入口、账户资料、Markdown 笔记，以及图片和文件附件。

默认公开地址：`https://v.ota.dpdns.org/`  
默认本机监听：`127.0.0.1:8088`  
默认安装目录：`/opt/service-vault`

## 架构与资源占用

- 后端：Go + Gin，所有业务接口位于 `/api/*`；
- 前端：React + TypeScript + Tailwind 4 + shadcn/ui（响应式分组侧栏、表格、表单、详情抽屉和设置工作台）；
- 前端数据与表单：TanStack Query、React Hook Form、Zod；
- 数据库：SQLite WAL，限制为一个连接并将 SQLite 页面缓存控制为约 4 MiB；
- 生产运行：前端构建结果嵌入 Go 二进制，容器内没有 Python、Node、Nginx 或其他常驻进程；
- 容器内存上限：`128 MiB`，设计常驻目标约为 `25–50 MiB`，实际值取决于卡片数量和并发上传；
- 构建方式：在宿主机本地用 Go 和 Node 编译（前端嵌入静态二进制），Docker 最终镜像使用 `scratch` 只放二进制，以 UID/GID `65532` 非 root 用户运行。

Go 和 Node 只在宿主机本地构建时使用，不会进入最终镜像，也不会常驻占用服务器内存。为避免编译占满 CPU，部署脚本默认只用一半核心并以 `nice` 降低优先级，可用环境变量 `VAULT_BUILD_JOBS` 覆盖。

## 功能

- 仅有一个管理员，无用户名，使用管理密码登录；
- 服务卡片 / 表格双视图、分类与标签筛选、搜索、排序、分页、批量收藏 / 删除和 CSV 导出；
- 服务详情抽屉与完整详情页，账号密码按需查看 / 复制，表单提供中文验证、网址补全和随机密码生成；
- Markdown 笔记支持阅读、编辑、分栏预览、专注模式、目录、标签、代码高亮、表格、待办、KaTeX 公式和 Mermaid 流程图；
- 笔记正文搜索、模板创建、Markdown 导入 / 导出、创建副本、自动保存、失败重试和当前浏览器会话草稿恢复；
- Cloudflare R2 图片与附件上传：选择、拖拽、粘贴、上传进度、取消与重试；图片嵌入正文，其他文件插入下载链接；
- R2 上传不设应用层大小和格式限制，服务附件也使用同一上传流程；历史本地加密截图兼容读取；
- 设置页面配置 R2、加密保存密钥并测试连接；浅色 / 深色 / 跟随系统、手机侧栏、全局搜索和键盘快捷操作；
- 修改管理密码后，其他浏览器的旧会话立即失效；
- 登录失败限速、CSRF、安全 Cookie、CSP、禁止 iframe 和敏感响应不缓存；
- `/api/healthz` 健康检查。

## 图片与附件存储（Cloudflare R2）

沿用 new-api 群聊大厅的图床方式：服务端签名上传 R2，返回公开 URL。上传先流式写入临时文件，计算签名后流式传入 R2，完成或失败后清理缓存，不把整个文件读入内存。

在「设置 → 图片与附件」启用 R2，填写 Cloudflare 账户 ID、存储桶名称、Access Key ID、Secret Access Key 和公开访问地址。公开地址可以使用 R2 自定义域名或已启用的 `r2.dev` 地址；API 令牌需要对应存储桶的对象读写权限。Endpoint 留空会由账户 ID 自动生成，区域存储桶可填写对应 S3 Endpoint。保存后密钥不会回显，后续留空保留已保存密钥。

应用层暂不限制文件大小或格式。反向代理和 Cloudflare 入口的请求限制仍由其配置决定。未配置 R2 时，笔记上传会提示前往设置；已有本地截图继续可用。

## 数据加密

以下内容使用 AES-256-GCM 字段级加密后才写入磁盘：

- 服务账号；
- 服务密码；
- Markdown 详细备注；
- 历史本地截图文件；
- R2 配置中的访问密钥。

R2 附件存放在配置的存储桶中，通过公开域名访问，不使用本地字段加密。笔记正文及其附件链接在本地加密保存。删除笔记、服务或附件关联时，R2 对象仍保留在存储桶中，可在 Cloudflare 控制台管理。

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
| `VAULT_MAX_UPLOAD_MB` | `8` | 仅兼容旧本地截图上传，1–25 MiB；不影响 R2 附件 |
| `VAULT_R2_ACCOUNT_ID` | 空 | 初始 Cloudflare 账户 ID |
| `VAULT_R2_ENDPOINT` | 自动生成 | 初始 R2 S3 Endpoint，支持区域 Endpoint |
| `VAULT_R2_BUCKET` | 空 | 初始 R2 存储桶；填入后启用 R2 |
| `VAULT_R2_ACCESS_KEY_ID` | 空 | 初始 R2 Access Key ID |
| `VAULT_R2_SECRET_ACCESS_KEY` | 空 | 初始 R2 Secret Access Key |
| `VAULT_R2_PUBLIC_URL` | 空 | 初始图床公开 HTTPS 地址 |

R2 环境变量仅在尚未保存网页配置时使用。网页保存的配置优先，路径前缀默认为 `service-vault`。Docker 部署时需将这些环境变量传入容器，或直接在网页中配置。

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

Vite 的 `/api` 默认代理到 `127.0.0.1:8088`，可通过 `VAULT_API_PROXY` 指定独立测试后端。生产环境不运行 Vite。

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

后端测试覆盖首次初始化、CSRF、凭据加密、历史截图加密与读取、密码修改后的会话失效，以及 R2 配置加密、密钥保留、签名、超过旧限制的任意格式附件、服务关联和临时文件清理。R2 自动化测试使用模拟传输；真实连接可在设置中填写自己的配置后测试。
部署脚本会先在宿主机执行 `go mod tidy` 生成完整的依赖校验信息并运行测试，再静态编译二进制；项目同时提交 `go.sum` 以校验依赖。`docker compose build` 此时只把编译好的二进制 COPY 进 `scratch` 镜像，不在容器内编译。
