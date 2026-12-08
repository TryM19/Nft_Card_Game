# 管理后台镜像：构建静态文件后交给 nginx。VITE_ASSET_API_URL 在构建时写进代码
FROM node:22-alpine AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
ARG VITE_ASSET_API_URL=http://localhost:4000
ENV VITE_ASSET_API_URL=$VITE_ASSET_API_URL
# 「链上卡牌」页面的链配置（链改造阶段 D）。留空时代码用默认值：本机节点上的 02CardPlayTestChain、对战改造第 5 步部署的卡牌合约 v2
ARG VITE_L1_RPC_URL=
ARG VITE_L1_CHAIN_ID=
ARG VITE_L1_CHAIN_NAME=
ARG VITE_CARDS_ADDRESS=
ARG VITE_POOL_ADDRESS=
ENV VITE_POOL_ADDRESS=$VITE_POOL_ADDRESS
ENV VITE_L1_RPC_URL=$VITE_L1_RPC_URL VITE_L1_CHAIN_ID=$VITE_L1_CHAIN_ID VITE_L1_CHAIN_NAME=$VITE_L1_CHAIN_NAME VITE_CARDS_ADDRESS=$VITE_CARDS_ADDRESS
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
