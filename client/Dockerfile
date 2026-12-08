# 游戏前端镜像：先用 Node 构建静态文件，再交给 nginx。
# VITE_* 变量是在「构建时」写进代码的，所以用 build args 传入，改了要重新构建
FROM node:22-alpine AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# 资源服务的对外地址（战场、界面素材清单，卡面图片，领 02 的水龙头）
ARG VITE_ASSET_API_URL=http://localhost:4000
ENV VITE_ASSET_API_URL=$VITE_ASSET_API_URL

# 我们的链和卡牌合约 v2（对战改造第 4 步起游戏从 Fuji 换到这条链）。
# 留空时代码用默认值：本机节点上的 02CardPlayTestChain、对战改造第 5 步部署的卡牌合约 v2
ARG VITE_L1_RPC_URL=
ARG VITE_L1_CHAIN_ID=
ARG VITE_L1_CHAIN_NAME=
ARG VITE_CARDS_ADDRESS=
ARG VITE_POOL_ADDRESS=
ARG VITE_ADMIN_URL=
ENV VITE_L1_RPC_URL=$VITE_L1_RPC_URL \
    VITE_L1_CHAIN_ID=$VITE_L1_CHAIN_ID \
    VITE_L1_CHAIN_NAME=$VITE_L1_CHAIN_NAME \
    VITE_CARDS_ADDRESS=$VITE_CARDS_ADDRESS \
    VITE_POOL_ADDRESS=$VITE_POOL_ADDRESS \
    VITE_ADMIN_URL=$VITE_ADMIN_URL

# 训练服务的对外地址（训练场第 8 步，11-06）
ARG VITE_TRAINING_API_URL=http://localhost:4100
ENV VITE_TRAINING_API_URL=$VITE_TRAINING_API_URL

RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
