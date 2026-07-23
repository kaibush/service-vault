#!/usr/bin/env bash
set -Eeuo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ ! -e /opt/service-vault/.env ]]; then
  echo "错误：尚未发现 /opt/service-vault/.env，请先运行首次部署脚本。" >&2
  exit 1
fi

exec bash "$script_dir/deploy-service-vault.sh"
