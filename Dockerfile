FROM node:20-bookworm-slim

WORKDIR /app

RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm install --omit=dev || npm install

COPY . .

RUN sed -i 's/\r$//' /app/start.sh /app/preload.cjs 2>/dev/null || true && \
    mkdir -p /app/db-init /app/data && \
    if [ -f /app/amazinh-mp.db ]; then cp /app/amazinh-mp.db /app/db-init/amazinh-mp.db; \
    elif [ -f /app/data/amazinh-mp.db ]; then cp /app/data/amazinh-mp.db /app/db-init/amazinh-mp.db; fi && \
    rm -f /app/amazinh-mp.db-wal /app/amazinh-mp.db-shm /app/data/amazinh-mp.db-wal /app/data/amazinh-mp.db-shm

ENV PORT=3000
ENV NODE_ENV=production
EXPOSE 3000

CMD ["sh", "/app/start.sh"]
