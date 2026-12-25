FROM node:20-bookworm-slim

WORKDIR /app

RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm install --omit=dev

COPY . .

RUN mkdir -p /app/db-init /app/data && \
    if [ -f /app/amazinh-mp.db ]; then cp /app/amazinh-mp.db /app/db-init/amazinh-mp.db; fi && \
    rm -f /app/amazinh-mp.db-shm /app/amazinh-mp.db-wal /app/data/amazinh-mp.db-shm /app/data/amazinh-mp.db-wal && \
    chmod +x /app/start.sh

ENV PORT=8080
ENV DATA_DIR=/app/data
ENV DB_PATH=/app/data/amazinh-mp.db
ENV NODE_ENV=production

EXPOSE 8080

CMD ["sh", "/app/start.sh"]
