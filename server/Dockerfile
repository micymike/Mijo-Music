FROM node:22-bookworm-slim

# Pinned CLIs: unpinned "latest" yt-dlp is the #1 cause of sudden stream
# breakage on YouTube hosts. Bump these deliberately (with a live smoke
# test), never implicitly via --no-cache rebuilds.
ARG YT_DLP_VERSION=2026.12.12
ARG DENO_VERSION=v2.9.10
ARG TARGETARCH

RUN apt-get -o Acquire::ForceIPv4=true -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30 update \
    && apt-get -o Acquire::ForceIPv4=true -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30 install -y --no-install-recommends \
        ca-certificates \
        curl \
        ffmpeg \
        python3 \
        python3-pip \
        unzip \
    && python3 -m pip install --no-cache-dir --break-system-packages \
        "yt-dlp[default]==${YT_DLP_VERSION}" \
    && test -x /usr/local/bin/yt-dlp \
    && /usr/local/bin/yt-dlp --version \
    && case "${TARGETARCH:-amd64}" in \
         amd64) DENO_ARCH=x86_64-unknown-linux-gnu ;; \
         arm64) DENO_ARCH=aarch64-unknown-linux-gnu ;; \
         *) echo "Unsupported TARGETARCH: ${TARGETARCH}" && exit 1 ;; \
       esac \
    && curl -fsSL --retry 3 \
        "https://dl.deno.land/release/${DENO_VERSION}/deno-${DENO_ARCH}.zip" \
        -o /tmp/deno.zip \
    && unzip -o /tmp/deno.zip -d /tmp/deno-bin \
    && install -m 0755 /tmp/deno-bin/deno /usr/local/bin/deno \
    && rm -rf /tmp/deno.zip /tmp/deno-bin \
    && test -x /usr/local/bin/deno \
    && /usr/local/bin/deno --version \
    && rm -rf /var/lib/apt/lists/*

RUN groupadd --system appuser \
    && useradd --system --gid appuser --uid 10001 --create-home --home-dir /home/appuser appuser

WORKDIR /app
COPY package*.json ./
COPY src ./src
RUN npm install --omit=dev --no-audit --no-fund \
    && chown -R appuser:appuser /app

RUN mkdir -p /data && chown appuser:appuser /data

USER appuser

ENV NODE_ENV=production
ENV PORT=5000
ENV HOST=0.0.0.0
ENV YT_DLP_PATH=/usr/local/bin/yt-dlp
ENV YT_DLP_JS_RUNTIME=deno
EXPOSE 5000

CMD ["node", "--experimental-sqlite", "src/index.js"]
