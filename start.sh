#!/bin/sh
set -e

mkdir -p /app/data

# Удаляем WAL/SHM, которые могут мешать открытию SQLite после переноса
rm -f /app/amazinh-mp.db-shm /app/amazinh-mp.db-wal
rm -f /app/data/amazinh-mp.db-shm /app/data/amazinh-mp.db-wal

# Если Volume пустой — копируем стартовую базу из репозитория
if [ ! -f /app/data/amazinh-mp.db ] && [ -f /app/db-init/amazinh-mp.db ]; then
  cp /app/db-init/amazinh-mp.db /app/data/amazinh-mp.db
fi

# Если приложение ищет базу в /app/amazinh-mp.db — делаем ссылку на Volume
if [ -f /app/data/amazinh-mp.db ]; then
  rm -f /app/amazinh-mp.db
  ln -s /app/data/amazinh-mp.db /app/amazinh-mp.db
fi

echo "=== Запуск app.js на порту ${PORT:-3000} ==="
exec node -r /app/preload.cjs /app/app.mjs
