FROM node:22-bookworm-slim

WORKDIR /app

COPY . .

# Устанавливаем переменные для Railway
ENV NODE_ENV=production
ENV PORT=8080
ENV DATA_DIR=/app/data
ENV HOST=0.0.0.0

# Создаём папку для базы данных (сюда будет смонтирован Volume)
RUN mkdir -p /app/data

EXPOSE 8080

CMD ["node", "server/index.js"]
