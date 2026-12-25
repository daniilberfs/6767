FROM node:20-bookworm-slim

WORKDIR /app

RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm install --omit=dev || npm install

COPY . .

# Сохраняем стартовую базу отдельно, чтобы постоянный диск (Volume) не затёр её
RUN mkdir -p /app/db-init && \
    if [ -f /app/amazinh-mp.db ]; then cp /app/amazinh-mp.db /app/db-init/amazinh-mp.db; \
    elif [ -f /app/data/amazinh-mp.db ]; then cp /app/data/amazinh-mp.db /app/db-init/amazinh-mp.db; fi && \
    rm -f /app/db-init/*.db-wal /app/db-init/*.db-shm /app/amazinh-mp.db-wal /app/amazinh-mp.db-shm

ENV DB_PATH=/app/data/amazinh-mp.db
ENV DATA_DIR=/app/data

EXPOSE 3000

CMD ["sh", "-c", "\
  mkdir -p /app/data && \
  rm -f /app/amazinh-mp.db-wal /app/amazinh-mp.db-shm /app/data/amazinh-mp.db-wal /app/data/amazinh-mp.db-shm && \
  if [ ! -f /app/data/amazinh-mp.db ] && [ -f /app/db-init/amazinh-mp.db ]; then cp /app/db-init/amazinh-mp.db /app/data/amazinh-mp.db; fi && \
  if [ -f /app/data/amazinh-mp.db ] && [ ! -L /app/amazinh-mp.db ]; then rm -f /app/amazinh-mp.db; ln -s /app/data/amazinh-mp.db /app/amazinh-mp.db; fi && \
  if [ -f /app/server/index.js ]; then node /app/server/index.js; \
  elif [ -f /app/app.js ]; then node /app/app.js; \
  else npm start; fi \
"]
