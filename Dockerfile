# ---- Web: type-check and bundle the React app into web/dist ----
FROM node:26-alpine AS web
WORKDIR /web
# Install dependencies first so this layer stays cached until the lockfile changes.
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

# ---- Build: compile a static binary with the web app embedded ----
FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
COPY --from=web /web/dist ./web/dist
# Shown by /healthz and in the startup log, so you can tell which build runs.
ARG VERSION=dev
# The compiler cache survives between builds, so a rebuild recompiles only
# what changed.
RUN --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w -X main.version=${VERSION}" -o /out/server ./cmd/server \
    && mkdir -p /out/data

# ---- Runtime: no shell, no package manager, non-root ----
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/server /server
# The SQLite database (DATABASE_PATH, /data/app.db). A new volume mounted
# here takes this folder's owner, so the app can write to it.
COPY --from=build --chown=nonroot:nonroot /out/data /data
USER nonroot:nonroot
EXPOSE 8080
ENV ADDR=:8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["/server", "healthcheck"]
ENTRYPOINT ["/server"]
