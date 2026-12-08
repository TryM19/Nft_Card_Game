# 资源服务镜像。数据库（data/）和上传文件（uploads/）放在卷里，重建容器不丢数据
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY scripts ./scripts

VOLUME ["/app/data", "/app/uploads"]
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:4000/api/health || exit 1

CMD ["node", "--disable-warning=ExperimentalWarning", "src/server.js"]
