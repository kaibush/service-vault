#!/usr/bin/env bash
set -Eeuo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "错误：请使用 root 从 SSH、Cockpit 或 VPS 控制台执行。" >&2
  exit 1
fi

source_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
install_dir=/opt/service-vault
compose_file="$install_dir/docker-compose.yml"
env_file="$install_dir/.env"
data_dir="$install_dir/data"

# 本地编译使用的 CPU 上限：默认占用一半核心，避免把服务器 CPU 跑满。
# 可用环境变量 VAULT_BUILD_JOBS 覆盖。
total_cpus="$(nproc 2>/dev/null || echo 2)"
build_jobs="${VAULT_BUILD_JOBS:-$(( total_cpus / 2 ))}"
[[ "$build_jobs" -lt 1 ]] && build_jobs=1

# 优先使用常见的 Go 安装路径。
export PATH="/usr/local/go/bin:${PATH}"

for command in docker openssl curl go npm; do
  if ! command -v "$command" >/dev/null 2>&1; then
    echo "错误：缺少命令 $command。请先安装后重试。" >&2
    exit 1
  fi
done
if ! docker compose version >/dev/null 2>&1; then
  echo "错误：未安装 Docker Compose v2 插件。" >&2
  exit 1
fi
if ! command -v gcc >/dev/null 2>&1; then
  echo "错误：SQLite 需要 CGO，请先安装 gcc（Ubuntu：apt-get install build-essential）。" >&2
  exit 1
fi

ca_bundle=/etc/ssl/certs/ca-certificates.crt
if [[ ! -e "$ca_bundle" ]]; then
  echo "错误：找不到 CA 证书 $ca_bundle，请安装 ca-certificates。" >&2
  exit 1
fi

echo "==> 使用最多 ${build_jobs}/${total_cpus} 个核心进行本地编译（nice 降低优先级）"

# 1) 本地构建前端，产物嵌入 Go 二进制。
echo "==> 构建前端"
(
  cd "$source_dir/frontend"
  if [[ -f package-lock.json ]]; then
    nice -n 10 npm ci --no-audit --no-fund
  else
    nice -n 10 npm install --no-audit --no-fund
  fi
  nice -n 10 npm run build
)
rm -rf "$source_dir/internal/webui/dist"
cp -a "$source_dir/frontend/dist" "$source_dir/internal/webui/dist"

# 2) 本地静态编译 Go 二进制（限制并行度和 CPU 占用）。
echo "==> 编译后端（静态链接，可在 scratch 镜像中运行）"
(
  cd "$source_dir"
  export GOMAXPROCS="$build_jobs"
  export CGO_ENABLED=1
  nice -n 10 go mod tidy
  nice -n 10 go test -p "$build_jobs" -tags='sqlite_omit_load_extension' ./...
  nice -n 10 go build -p "$build_jobs" \
    -buildvcs=false -trimpath -tags='netgo osusergo sqlite_omit_load_extension' \
    -ldflags='-s -w -linkmode external -extldflags "-static"' \
    -o "$source_dir/service-vault" ./cmd/service-vault
)

if file "$source_dir/service-vault" | grep -q 'dynamically linked'; then
  echo "错误：编译出的二进制不是静态链接，无法在 scratch 镜像中运行。" >&2
  exit 1
fi

# 3) 准备安装目录：只需运行镜像所需的产物，不再放源码。
install -d -m 0750 "$install_dir"
install -d -m 0700 "$data_dir"
install -m 0644 "$source_dir/docker-compose.yml" "$compose_file"
install -m 0644 "$source_dir/Dockerfile" "$install_dir/Dockerfile"
install -m 0644 "$source_dir/.dockerignore" "$install_dir/.dockerignore"
install -m 0755 "$source_dir/service-vault" "$install_dir/.service-vault.next"
mv -f "$install_dir/.service-vault.next" "$install_dir/service-vault"
install -m 0644 "$ca_bundle" "$install_dir/ca-certificates.crt"
install -d -m 0750 -o root -g 65532 "$install_dir/runner"
if command -v codex >/dev/null 2>&1 || [[ -n "${VAULT_CODEX_BINARY:-}" ]]; then
  bash "$source_dir/install-codex-runner.sh"
else
  echo "未检测到 Codex；账号资料库仍可使用。安装后执行 install-codex-runner.sh 启用项目任务。"
fi

# 4) 密钥文件：首次运行生成，之后保留。
if [[ ! -e "$env_file" ]]; then
  umask 077
  temporary_env="$(mktemp "$install_dir/.env.XXXXXX")"
  master_key="$(openssl rand -hex 32)"
  session_secret="$(openssl rand -hex 32)"
  setup_token="$(openssl rand -hex 24)"
  {
    printf 'VAULT_MASTER_KEY_HEX=%s\n' "$master_key"
    printf 'VAULT_SESSION_SECRET_HEX=%s\n' "$session_secret"
    printf 'VAULT_SETUP_TOKEN=%s\n' "$setup_token"
  } > "$temporary_env"
  chmod 0600 "$temporary_env"
  mv "$temporary_env" "$env_file"
  unset master_key session_secret setup_token
  echo "已创建新的密钥文件：$env_file（内容未输出）"
else
  chmod 0600 "$env_file"
  for variable in VAULT_MASTER_KEY_HEX VAULT_SESSION_SECRET_HEX VAULT_SETUP_TOKEN; do
    if ! grep -Eq "^${variable}=.+" "$env_file"; then
      echo "错误：$env_file 缺少 $variable。" >&2
      exit 1
    fi
  done
  echo "保留已有密钥文件：$env_file"
fi

chown -R 65532:65532 "$data_dir"
chmod 0700 "$data_dir"

# 5) 打包运行镜像（此时容器构建只做 COPY，非常快）并启动。
cd "$install_dir"
docker compose -f "$compose_file" config >/dev/null
docker compose -f "$compose_file" up -d --build --remove-orphans

healthy=0
for _ in $(seq 1 30); do
  if curl -fsS --connect-timeout 2 --max-time 4 http://127.0.0.1:8088/api/healthz >/dev/null; then
    healthy=1
    break
  fi
  sleep 2
done
if [[ "$healthy" -ne 1 ]]; then
  echo "错误：Service Vault 未能通过健康检查。最近日志：" >&2
  docker compose -f "$compose_file" logs --tail=100 service-vault >&2 || true
  exit 1
fi

echo
echo "Service Vault 已运行：http://127.0.0.1:8088"
echo "公开地址（完成 DNS 和 Caddy 后）：https://v.ota.dpdns.org/"
echo
echo "首次初始化令牌不会自动输出。需要时执行："
echo "  sed -n 's/^VAULT_SETUP_TOKEN=//p' /opt/service-vault/.env"
echo
echo "密钥与数据必须一起备份："
echo "  /opt/service-vault/.env"
echo "  /opt/service-vault/data/"
