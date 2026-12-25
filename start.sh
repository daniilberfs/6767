#!/bin/sh
set -e

mkdir -p /app/data

# Удаляем WAL/SHM, которые могут мешать открытию SQLite
rm -f /app/data/amazinh-mp.db-shm /app/data/amazinh-mp.db-wal
rm -f /app/amazinh-mp.db-shm /app/amazinh-mp.db-wal

# Если Volume пустой и есть стартовая база в db-init — копируем её
if [ ! -f /app/data/amazinh-mp.db ] && [ -f /app/db-init/amazinh-mp.db ]; then
  cp /app/db-init/amazinh-mp.db /app/data/amazinh-mp.db
fi

echo "=== Запуск server/index.js на порту ${PORT:-8080} ==="
exec node /app/server/index.js
