FROM node:22-bookworm-slim
WORKDIR /app
COPY . .
ENV NODE_ENV=production
ENV PORT=8080
ENV DATA_DIR=/app/data
ENV HOST=0.0.0.0
RUN mkdir -p /app/data
EXPOSE 8080
CMD ["node", "server/index.js"]
