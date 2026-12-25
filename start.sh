#!/bin/sh
set -e

mkdir -p /app/data

# Убираем WAL/SHM, которые могли остаться от старой базы
rm -f /app/amazinh-mp.db-wal /app/amazinh-mp.db-shm \
      /app/data/amazinh-mp.db-wal /app/data/amazinh-mp.db-shm

# Копируем стартовую базу на постоянный диск, если её там ещё нет
if [ ! -f /app/data/amazinh-mp.db ] && [ -f /app/db-init/amazinh-mp.db ]; then
  cp /app/db-init/amazinh-mp.db /app/data/amazinh-mp.db
fi

# Если приложение ищет базу в /app/amazinh-mp.db — делаем ссылку на Volume
if [ -f /app/data/amazinh-mp.db ] && [ ! -L /app/amazinh-mp.db ]; then
  rm -f /app/amazinh-mp.db
  ln -s /app/data/amazinh-mp.db /app/amazinh-mp.db
fi

echo "=== Запуск приложения ==="
if [ -f /app/app.js ]; then
  exec node -r /app/preload.cjs /app/app.js
elif [ -f /app/server/index.js ]; then
  exec node -r /app/preload.cjs /app/server/index.js
elif [ -f /app/server.js ]; then
  exec node -r /app/preload.cjs /app/server.js
else
  exec npm start
fi
