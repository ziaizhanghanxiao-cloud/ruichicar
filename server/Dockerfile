# syntax=docker/dockerfile:1
FROM node:20-slim
ENV NODE_ENV=production \
    TZ=Asia/Shanghai \
    HOST=0.0.0.0 \
    PORT=80
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY schema.sql ./
COPY src ./src
COPY scripts ./scripts
EXPOSE 80
CMD ["node", "src/server.js"]
