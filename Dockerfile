# Образ для Fly.io (тариф Free: $5/мес расходов покрываются при привязанной
# карте) и других хостингов с Docker. Сайту нужен постоянный диск /app/data.
FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/app/data

WORKDIR /app

COPY package.json ./
COPY server ./server
COPY public ./public

# Запускаемся от root, чтобы постоянный том Fly Volume был гарантированно
# доступен на запись (Fly монтирует тома с владельцем root).
RUN mkdir -p /app/data

# Постоянный диск подключается томом хостинга в /app/data (VOLUME в Dockerfile
# не поддерживается Railway; для Fly тома задаются в fly.toml, для Docker — в compose).
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "--env-file-if-exists=.env", "server/index.js"]
