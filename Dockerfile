# 本地已经用宿主机的 Go 静态编译好二进制（见 deploy-service-vault.sh），
# 这里只把它放进最小的 scratch 镜像运行，容器内不再编译，也没有 Go/Node。
FROM scratch
COPY ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY service-vault /service-vault
USER 65532:65532
EXPOSE 8088
ENV VAULT_ADDRESS=:8088 \
    VAULT_DATA_DIR=/data \
    VAULT_COOKIE_SECURE=true \
    VAULT_MAX_UPLOAD_MB=8
HEALTHCHECK --interval=30s --timeout=4s --start-period=10s --retries=3 CMD ["/service-vault", "healthcheck"]
ENTRYPOINT ["/service-vault"]
