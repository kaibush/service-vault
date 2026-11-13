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
- 构建方式：GitHub Actions 使用多阶段 Dockerfile 构建前端和静态 Go 二进制，最终 `scratch` 镜像只包含二进制与 CA 证书，以 UID/GID `65532` 非 root 用户运行。

Go、Node 和 gcc 只存在于构建阶段。本机部署直接下载 Actions 发布的镜像，无需安装编译工具。

## 功能

- 使用用户名和密码登录，支持管理员创建、编辑、停用和删除用户；
- 服务卡片 / 表格双视图、分类与标签筛选、搜索、排序、分页、批量收藏 / 删除和 CSV 导出；
- 服务详情抽屉与完整详情页，账号密码按需查看 / 复制，表单提供中文验证、网址补全和随机密码生成；
- 账号与密码支持多张自定义表格，可增删、排列字段，并配置文本、密码、开关、数字、日期、选项等单元格组件；
- Markdown 笔记支持阅读、编辑、分栏预览、专注模式、目录、标签、代码高亮、表格、待办、KaTeX 公式和 Mermaid 流程图；
- 笔记正文搜索、Markdown 导入 / 导出、创建副本、自动保存和失败重试；阅读、编辑、分栏切换保留编辑器实例和撤销记录；
- 新建笔记可选择空白、完整模板或恢复草稿；多份新笔记草稿按登录账号保存在当前浏览器，刷新或关闭后仍可恢复，点击“创建”才同步到资料库；已有笔记的未保存修改仍可在当前浏览器会话中恢复；
- Cloudflare R2 图片与附件上传：选择、拖拽、粘贴、上传进度、取消与重试；图片嵌入正文，其他文件插入下载链接；
- R2 上传不设应用层大小和格式限制，服务附件也使用同一上传流程；历史本地加密截图兼容读取；
- 设置页面配置 R2、加密保存密钥并测试连接；浅色 / 深色 / 跟随系统、手机侧栏、全局搜索和键盘快捷操作；
- 修改登录密码后，仅该用户在其他浏览器中的旧会话立即失效；
- 登录失败限速、CSRF、安全 Cookie、CSP、禁止 iframe 和敏感响应不缓存；
- `/api/healthz` 健康检查。

## 用户与权限

旧版升级时，原管理密码的 bcrypt 哈希会自动迁移到 `admin` 用户，密码保持不变；旧登录会话会退出。升级后使用 **`admin` + 原管理密码** 登录，再到「用户管理」修改用户名、显示名称或创建其他账号。迁移可重复执行，不会重置已有用户。

管理员可以管理用户、重置密码、停用账号和分配角色。用户名不区分大小写且不能重复；不能删除或停用当前用户，也不能移除最后一位启用的管理员。修改用户信息、权限或密码会使该用户的旧会话失效，其他用户不受影响。普通成员只能修改自己的登录密码，不能调用用户管理、供应商、Codex 执行和存储配置修改接口。

所有用户共享服务、笔记、项目和账号资料，可查看与编辑这些内容；此版本不做每用户的资料隔离。成员仍可上传笔记附件；只有管理员可以修改本机项目目录和发起 Codex 任务。系统不开放公开注册，由管理员创建账号。

升级前请同时备份 `.env` 与 SQLite 数据库。登录迁移会移除旧的全局管理密码设置；如回退到旧程序，需一并恢复升级前的数据库备份。

## 项目、账号与 Codex 工作台

「项目管理」可分别设置项目名称、备注和本机目录。「账号与密码」按项目管理表格：每个项目都有自己的账号表，可单独增删列、修改类型和编排，也可在项目下新建多张表。未归属项目的表格在“未分配项目”中管理。“编排列”支持新增、删除、重命名、拖动排序、列宽、隐藏、必填和默认值；支持文本、多行文本、密码、开关、数字、日期、日期时间、网址、单选、多选和项目共 11 种组件，单选/多选的选项可自行填写。每张表支持 1–100 列，至少显示一列。

使用步骤：

1. 在“当前项目”中选择或新建项目，使用该项目的账号表；也可点击“新建表格”选择账号管理、订阅管理或空白模板。
2. 点击“编排列”或表头的列名，选择字段后设置组件、选项和填写规则；手机端选中字段会自动滚到设置区域。
3. 拖动字段或使用上下箭头调整顺序，点击“保存编排”。
4. 点击“新增记录”填写内容；之后可以直接点击单元格修改，开关点击即保存。
5. 在每条记录的“…”菜单中编辑隐藏字段或删除记录；在表格右上角的“…”菜单中修改表格设置、导入项目账号或删除自建表格。

点击单元格进入编辑，保存按钮或 Enter 提交，Escape 取消；开关点击即保存。也可通过记录菜单编辑全部字段（包括隐藏列）。支持搜索、按列升降序排序和每页 50 条记录。表格配置与数据都保存到后端，刷新或切换设备仍保留；密码不会出现在列表响应中，按需查看后 30 秒自动隐藏，切换到后台时也会隐藏。编辑整条记录时未改动密码会保留原值，清空需明确操作。

升级时会把旧总表的列配置分别保存为各已有项目的初始配置，原有账号按所属项目显示，保留 ID、密码和数据，无需重新录入。此后修改列只影响当前表格；新建项目使用标准账号列。旧自建表格保留在“未分配项目”中。所属项目独立于列字段保存，删列不会改变记录归属。项目基础表可重命名和调整全部字段，但不能单独删除；删除没有记录或任务会话的项目时会一并删除其空表格和配置。隐藏列保留数据，删除列或表格会在确认后删除对应数据。类型转换仅在所有已有值均可转换时保存，失败时整批保持原样；已有密码不能改为公开类型。版本检查会拒绝覆盖其他窗口刚保存的更改。

项目账号表的“表格操作 → 导入 CSV / JSON”保留原有批量导入格式（自定义表格暂不支持批量导入）。导入对照各目标项目的字段配置校验，新字段使用该项目的默认值；页面提供 CSV 模板和导入预览；CSV 支持中文表头 `项目,名称,账号,密码,备注,网址,创建时间` 及对应英文表头，也可直接粘贴无表头的数据行（必须按上述顺序提供 7 列，空值保留该列）。带表头时可调整列顺序或省略可选列。字段使用英文逗号分隔；含逗号或换行的字段用英文双引号包裹，字段内的双引号写成 `""`。JSON 使用 `project,label,username,password,notes,url,createdAt`。创建时间支持 Unix 秒、ISO 8601、`YYYY-MM-DD` 或 `YYYY/MM/DD`，日期后可加 `HH:mm` 或 `HH:mm:ss`（未指定时区按 UTC）。可统一指定项目，或按文件中的项目名称自动创建。默认跳过项目、名称和用户名均相同的记录。任何一行校验失败时整批不写入，每次最多 5000 条且请求最多 2 MiB。

「Codex 工作台」通过本机 `codex exec --json` 执行真实项目任务，支持选择项目目录、模型供应商、模型和只读/允许修改项目权限。会话会保存用户消息、Codex 回复、命令执行与文件变更摘要；关闭页面后任务继续运行，再次打开可查看进度和结果。可停止任务、继续已有 Codex 会话；同一项目同时只执行一个任务，执行器最多同时运行两个任务。单个任务最多 45 分钟，长输出以截断标记保留摘要。

供应商配置支持本机 Codex 已有登录，以及多个兼容 **Responses API** 的自定义供应商。API Key 加密保存且不回显，编辑时留空保留；“测试连接”读取模型列表，实际任务通过供应商的 Responses API 执行。账号密码不会自动加入任务提示词。

### 安装本机执行器

在宿主机安装并登录 Codex，确认当前用户的 `codex exec` 可以正常工作。默认执行器使用 root 的本机 Codex 配置；也可以在 `/opt/service-vault/runner.env` 中指定独立的 `CODEX_HOME`。更新部署脚本检测到 Codex 后会安装执行器，已有安装也可以单独执行：

```bash
bash /root/project/service-vault/install-codex-runner.sh
systemctl status service-vault-runner
```

执行器以独立 systemd 服务运行，通过 `/opt/service-vault/runner/codex.sock` 与 Vault 容器通信，不监听公网端口。容器仍使用原有的非 root、只读运行环境；Codex 子进程及其资源占用属于宿主机执行器。

`/opt/service-vault/runner.env` 中可配置 `VAULT_CODEX_BINARY`（Codex 可执行文件）、`VAULT_PROJECT_ROOTS`（允许的项目根目录，多个路径以冒号分隔，默认 `/root/project`）、`VAULT_RUNNER_SOCKET` 和 `PATH`。修改后执行 `systemctl restart service-vault-runner`。目录选择与执行都会解析真实路径并校验允许范围，符号链接无法绕过根目录校验；任务使用 Codex 的 `read-only` 或 `workspace-write` 沙箱，不自动绕过沙箱限制。执行器重启会停止其任务，Vault 重启后会把未结束任务标记为中断。

项目、账号、供应商和对话记录都按记录加密保存到 SQLite。备份原来的 `.env` 与 `data` 即可保存这些内容；本机项目文件和 Codex 自身登录配置需要单独备份。

已选择并通过根目录校验的普通目录也可执行任务，无需先创建 Git 仓库。长会话保留最近 200 条执行事件，过长的历史文字会显示截断标记，避免日志持续增长拖慢页面；完整 Codex 会话仍由本机 CLI 保存并用于续接。

接口和行为依据：[Codex 非交互模式](https://developers.openai.com/codex/noninteractive) 与 [Codex 供应商配置](https://learn.chatgpt.com/docs/config-file/config-reference)。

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

登录密码使用 bcrypt cost 12 单向哈希，无法从数据库中还原。密码不会随服务详情返回，只有点击“查看账号和密码”时才通过单独的受保护 POST 接口解密。

## 首次部署

需要服务器已经安装 Docker Engine、Docker Compose v2、OpenSSL、curl 和 jq（Ubuntu：`apt-get install jq`），并且仓库已有成功的镜像发布。使用 root 终端执行：

```bash
bash /root/project/service-vault/deploy-service-vault.sh
```

脚本会：

- 读取 GitHub 最新 Release，下载 Actions 构建的 Linux amd64 镜像包；
- 校验 SHA-256 和镜像中的提交编号，导入 Docker；
- 首次运行时随机生成主密钥、会话密钥和初始化令牌；
- 将秘密保存到 `/opt/service-vault/.env`，权限设置为 `0600`，不会输出秘密内容；
- 创建 `/opt/service-vault/data` 并设置容器用户权限；
- 将运行配置固定到该提交的镜像，并同步本机 Codex 执行器二进制；
- 启动仅绑定 `127.0.0.1:8088` 的容器；
- 等待健康检查成功。

部署不会重新编译，也不会创建镜像备份。下载的临时镜像包在结束时删除；已有密钥和业务数据保留。

### 首次登录

新安装没有默认账号或密码。第一次打开页面时，需要初始化令牌，并由你设置管理员用户名、显示名称和密码。

只在 root 终端查看初始化令牌：

```bash
sed -n 's/^VAULT_SETUP_TOKEN=//p' /opt/service-vault/.env
```

随后访问：

```text
https://v.ota.dpdns.org/
```

输入初始化令牌，设置 3–64 位用户名和至少 12 个字符的登录密码。初始化完成后，令牌继续保存在 `.env` 中作为部署资料，但网页不会再次接受初始化。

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
| 登录用户名 | 新安装时自行设置；旧版升级后原管理员为 `admin`，可在用户管理中修改 |
| 登录密码 | 首次初始化时由你设置；数据库只保存 bcrypt 哈希，无法查看原密码 |
| 初始化令牌 | `/opt/service-vault/.env` 中的 `VAULT_SETUP_TOKEN` |
| 数据主密钥 | `/opt/service-vault/.env` 中的 `VAULT_MASTER_KEY_HEX` |
| 会话签名密钥 | `/opt/service-vault/.env` 中的 `VAULT_SESSION_SECRET_HEX` |
| SQLite 数据库 | `/opt/service-vault/data/vault.db` |
| 加密截图 | `/opt/service-vault/data/screenshots/*.bin` |

不要把 `.env` 发到聊天、截图、Git 仓库或公开日志中。`VAULT_MASTER_KEY_HEX` 丢失后，已有账号、密码、备注和截图无法恢复。

### 忘记登录密码

在服务器的交互式 root 终端执行：

```bash
cd /opt/service-vault
docker compose exec -it service-vault /service-vault reset-password admin
```

终端会隐藏输入的新密码。将命令中的 `admin` 替换为需要重置的用户名。重置会重新启用该用户并退出其旧登录会话，其他用户和共享资料不受影响。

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

推送代码到 `https://github.com/kaibush/service-vault`，等待 Actions 的 `Build and publish image` 成功后执行：

```bash
bash /root/project/service-vault/update-service-vault.sh
```

更新脚本直接安装最新 Release 中的镜像，保留 `/opt/service-vault/.env` 和 `/opt/service-vault/data`，重启服务并进行健康检查。通过 `VAULT_RELEASE_TAG=build-完整提交编号` 可指定某次发布。更新时不备份镜像。

工作流位于 `.github/workflows/image.yml`，在 `main`/`master` 推送、`v*` 标签或手动触发时运行；PR 只执行检查。发布前运行 Go 测试、静态检查、TypeScript 检查和容器启动检查，然后发布 `ghcr.io/kaibush/service-vault:latest`、`sha-完整提交编号` 及 GitHub Release 镜像包与校验值。工作流使用仓库内置 `GITHUB_TOKEN`，无需额外配置发布密钥；本机通过公开 Release 下载镜像包。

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
GitHub Actions 会在发布镜像前执行上述检查，并实际启动最终的 `scratch` 镜像验证健康接口。需要本地构建镜像时可执行 `docker build -t service-vault:dev .`；生产部署脚本使用已经发布的镜像。
