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
repository=kaibush/service-vault
archive_name=service-vault-linux-amd64.tar.gz

for command in docker openssl curl jq sha256sum; do
  if ! command -v "$command" >/dev/null 2>&1; then
    echo "错误：缺少命令 $command。请先安装后重试。" >&2
    exit 1
  fi
done
docker compose version >/dev/null
if [[ "$(uname -m)" != x86_64 ]]; then
  echo "错误：当前发布镜像适用于 Linux amd64。" >&2
  exit 1
fi

release_path=latest
if [[ -n "${VAULT_RELEASE_TAG:-}" ]]; then
  if [[ ! "$VAULT_RELEASE_TAG" =~ ^[a-zA-Z0-9._-]+$ ]]; then
    echo "错误：发布版本标识无效。" >&2
    exit 1
  fi
  release_path="tags/$VAULT_RELEASE_TAG"
fi
release_dir="$(mktemp -d /tmp/service-vault-release.XXXXXX)"
extract_container=""
cleanup() {
  if [[ -n "$extract_container" ]]; then
    docker rm -f "$extract_container" >/dev/null 2>&1 || true
  fi
  rm -rf "$release_dir"
}
trap cleanup EXIT

echo "==> 读取 GitHub Actions 发布的镜像版本"
curl -fsSL --retry 3 --connect-timeout 10 --max-time 60 \
  "https://api.github.com/repos/$repository/releases/$release_path" \
  -o "$release_dir/release.json"
revision="$(jq -er '.target_commitish' "$release_dir/release.json")"
if [[ ! "$revision" =~ ^[0-9a-f]{40}$ ]]; then
  echo "错误：发布版本未绑定完整的提交编号。" >&2
  exit 1
fi
image="ghcr.io/$repository:sha-$revision"
archive_url="$(jq -er --arg name "$archive_name" '.assets[] | select(.name == $name) | .browser_download_url' "$release_dir/release.json")"
checksum_url="$(jq -er '.assets[] | select(.name == "SHA256SUMS") | .browser_download_url' "$release_dir/release.json")"

echo "==> 下载并校验镜像：$revision"
curl -fsSL --retry 3 --connect-timeout 10 --max-time 300 \
  "$archive_url" -o "$release_dir/$archive_name"
curl -fsSL --retry 3 --connect-timeout 10 --max-time 60 \
  "$checksum_url" -o "$release_dir/SHA256SUMS"
(
  cd "$release_dir"
  # 只接受本次镜像文件的校验值。
  grep -E '^[0-9a-f]{64}  service-vault-linux-amd64\.tar\.gz$' SHA256SUMS > image.sha256
  [[ "$(wc -l < image.sha256)" -eq 1 ]]
  sha256sum --check image.sha256
)
docker load --input "$release_dir/$archive_name"
loaded_revision="$(docker image inspect "$image" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')"
if [[ "$loaded_revision" != "$revision" ]]; then
  echo "错误：镜像提交编号与发布版本不一致。" >&2
  exit 1
fi

install -d -m 0750 "$install_dir"
install -d -m 0700 -o 65532 -g 65532 "$data_dir"
install -d -m 0750 -o root -g 65532 "$install_dir/runner"
if [[ ! -e "$env_file" ]]; then
  umask 077
  temporary_env="$(mktemp "$install_dir/.env.XXXXXX")"
  {
    printf 'VAULT_MASTER_KEY_HEX=%s\n' "$(openssl rand -hex 32)"
    printf 'VAULT_SESSION_SECRET_HEX=%s\n' "$(openssl rand -hex 32)"
    printf 'VAULT_SETUP_TOKEN=%s\n' "$(openssl rand -hex 24)"
  } > "$temporary_env"
  chmod 0600 "$temporary_env"
  mv "$temporary_env" "$env_file"
  echo "已创建密钥文件：$env_file（内容未输出）"
else
  chmod 0600 "$env_file"
  for variable in VAULT_MASTER_KEY_HEX VAULT_SESSION_SECRET_HEX VAULT_SETUP_TOKEN; do
    if ! grep -Eq "^${variable}=.+" "$env_file"; then
      echo "错误：$env_file 缺少 $variable。" >&2
      exit 1
    fi
  done
fi
chown -R 65532:65532 "$data_dir"

# 安装时写入本次镜像引用，后续 compose 命令仍使用同一提交。
sed "s|^    image:.*$|    image: $image|" "$source_dir/docker-compose.yml" \
  > "$release_dir/docker-compose.yml"
docker compose --project-directory "$install_dir" -f "$release_dir/docker-compose.yml" config --quiet
install -m 0644 "$release_dir/docker-compose.yml" "$compose_file"
docker compose -f "$compose_file" up -d --no-build --pull never --remove-orphans

healthy=0
for _ in $(seq 1 30); do
  if docker compose -f "$compose_file" exec -T service-vault /service-vault healthcheck >/dev/null 2>&1; then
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

# 本机执行器使用与容器相同的二进制。
extract_container="$(docker create "$image")"
docker cp "$extract_container:/service-vault" "$install_dir/.service-vault.next"
docker rm "$extract_container" >/dev/null
extract_container=""
chmod 0755 "$install_dir/.service-vault.next"
mv -f "$install_dir/.service-vault.next" "$install_dir/service-vault"
if command -v codex >/dev/null 2>&1 || [[ -n "${VAULT_CODEX_BINARY:-}" ]]; then
  bash "$source_dir/install-codex-runner.sh"
fi

echo "Service Vault 已更新：http://127.0.0.1:8088"
echo "镜像：$image"
echo "公开地址：https://v.ota.dpdns.org/"
