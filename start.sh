#!/bin/sh
set -e

mkdir -p /app/data

# Удаляем старые WAL/SHM файлы SQLite, чтобы база открылась без ошибок
rm -f /app/amazinh-mp.db-shm /app/amazinh-mp.db-wal
rm -f /app/data/amazinh-mp.db-shm /app/data/amazinh-mp.db-wal

# Если Volume пустой — копируем стартовую базу из репозитория
if [ ! -f /app/data/amazinh-mp.db ] && [ -f /app/db-init/amazinh-mp.db ]; then
  cp /app/db-init/amazinh-mp.db /app/data/amazinh-mp.db
fi

# Ссылка на случай, если какой-то модуль ищет базу в /app/amazinh-mp.db
if [ -f /app/data/amazinh-mp.db ]; then
  rm -f /app/amazinh-mp.db
  ln -s /app/data/amazinh-mp.db /app/amazinh-mp.db
fi

echo "=== Запуск app.js на порту ${PORT:-8080} ==="
exec node -r /app/preload.cjs /app/app.js
