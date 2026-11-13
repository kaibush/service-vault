# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS frontend
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM golang:1.25-bookworm AS backend
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY cmd/ ./cmd/
COPY internal/ ./internal/
COPY --from=frontend /src/frontend/dist/ ./internal/webui/dist/
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=1 go build -buildvcs=false -trimpath \
    -tags='netgo osusergo sqlite_omit_load_extension' \
    -ldflags='-s -w -linkmode external -extldflags "-static"' \
    -o /out/service-vault ./cmd/service-vault

# 运行镜像仅含静态二进制和证书，不包含构建工具。
FROM scratch
COPY --from=backend /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=backend /out/service-vault /service-vault
USER 65532:65532
EXPOSE 8088
ENV VAULT_ADDRESS=:8088 \
    VAULT_DATA_DIR=/data \
    VAULT_COOKIE_SECURE=true \
    VAULT_MAX_UPLOAD_MB=8
HEALTHCHECK --interval=30s --timeout=4s --start-period=10s --retries=3 CMD ["/service-vault", "healthcheck"]
ENTRYPOINT ["/service-vault"]
