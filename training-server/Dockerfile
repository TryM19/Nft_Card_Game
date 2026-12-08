# 训练服务镜像（训练场第 8 步，11-06）：不上链的训练局（JS 结算 + NPC），只读链、没有私钥。
# 训练局只存在内存里，容器重启就没了（docs/训练场-进度.md 第 2 节第 8 条），所以不挂卷
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src

EXPOSE 4100

HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:4100/api/health || exit 1

CMD ["node", "src/server.js"]
