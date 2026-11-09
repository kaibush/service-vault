#!/usr/bin/env bash
set -Eeuo pipefail
install_dir=/opt/service-vault
codex_binary="${VAULT_CODEX_BINARY:-$(command -v codex || true)}"
if [[ -z "$codex_binary" || ! -x "$codex_binary" ]]; then
  echo '未找到本机 Codex。安装并登录 Codex 后，再执行 install-codex-runner.sh。' >&2
  exit 1
fi
install -d -m 0750 -o root -g 65532 "$install_dir/runner"
if [[ ! -f "$install_dir/runner.env" ]]; then
  umask 077
  {
    printf 'VAULT_CODEX_BINARY=%s\n' "$codex_binary"
    printf 'VAULT_RUNNER_SOCKET=%s/runner/codex.sock\n' "$install_dir"
    printf 'VAULT_PROJECT_ROOTS=/root/project\n'
    printf 'PATH=%s:/usr/local/go/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\n' "$(dirname "$codex_binary")"
  } > "$install_dir/runner.env"
fi
cat > /etc/systemd/system/service-vault-runner.service <<'UNIT'
[Unit]
Description=Service Vault local Codex runner
After=network.target

[Service]
Type=simple
User=root
Environment=HOME=/root
EnvironmentFile=/opt/service-vault/runner.env
WorkingDirectory=/root/project
ExecStart=/opt/service-vault/service-vault runner
Restart=on-failure
RestartSec=3
KillMode=control-group
TimeoutStopSec=10
UMask=0077
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable service-vault-runner.service
systemctl restart service-vault-runner.service
systemctl is-active --quiet service-vault-runner.service
echo '本机 Codex 执行器已启动，使用私有 Unix socket。'
