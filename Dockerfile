# AI Video Factory — Studio (Next.js) + render araçları. Coolify "Dockerfile" build pack'i için.
# Remotion render'ı için ffmpeg, Chrome for Testing; YouTube analizi için yt-dlp + deno gerekir.
FROM node:24-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    NEXT_TELEMETRY_DISABLED=1 \
    CI=1

# ffmpeg/ffprobe, Chrome'un paylaşımlı kütüphaneleri (Remotion belgesindeki liste), yazı tipleri, tini (zombi süreçler).
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl unzip tini ffmpeg \
      fonts-liberation fonts-noto-color-emoji \
      libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libgbm1 libasound2 libxrandr2 libxkbcommon0 \
      libxfixes3 libxcomposite1 libxdamage1 libpango-1.0-0 libcairo2 libcups2 libxshmfence1 \
      libdrm2 libglib2.0-0 libx11-6 libxext6 libxcb1 \
 && rm -rf /var/lib/apt/lists/*

# Chrome for Testing (macOS'ta doğrulanan tür); Remotion bu yolu YS_BROWSER_EXECUTABLE ile kullanır.
RUN npx --yes @puppeteer/browsers install chrome@stable --path /opt/browsers \
 && ln -s "$(find /opt/browsers -type f -name chrome -path '*chrome-linux64*' | head -1)" /usr/local/bin/chrome \
 && chrome --version

# yt-dlp (kendi içinde Python taşıyan tek dosya) ve YouTube'un JS sınamaları için deno.
RUN curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux -o /usr/local/bin/yt-dlp \
 && chmod +x /usr/local/bin/yt-dlp
COPY --from=denoland/deno:bin /deno /usr/local/bin/deno

ENV YS_BROWSER_EXECUTABLE=/usr/local/bin/chrome \
    YS_YTDLP=/usr/local/bin/yt-dlp

RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN NODE_OPTIONS=--max-old-space-size=3072 pnpm studio:build

# Kalıcı veri (.data) Coolify'da bu yola bağlanır.
RUN mkdir -p /app/.data
EXPOSE 3100
ENTRYPOINT ["tini", "--"]
CMD ["pnpm", "--filter", "@ys/studio", "exec", "next", "start", "-p", "3100", "-H", "0.0.0.0"]
