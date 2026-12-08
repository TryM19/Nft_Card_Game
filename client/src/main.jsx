/**
 * 应用入口文件
 * 职责：挂载 React 根节点，并自上而下装配三层「外壳」——
 *   1. BrowserRouter：提供前端路由能力（History 模式），使子组件可用 useNavigate / Route
 *   2. GlobalContextProvider：提供全局 Web3 状态（钱包地址、合约实例等），
 *      必须包在路由内部，因为 context 内部会用到路由的跳转能力
 *   3. Routes：声明页面级路由表
 * 同时在这里一次性引入全局样式 index.css（含 Tailwind 指令与自定义字体/动画）。
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { OnboardModal } from './components';
import {
  AvatarPage,
  Battleground,
  CardPool,
  CreateBattle,
  Battle,
  JoinBattle,
  Landing,
  Register,
  Training,
  TrainingBattle,
} from './page';
import { GlobalContextProvider } from './context';
import './index.css';
import { loadRemoteAssets } from './assets/assetStore';

// 先读资源服务的清单（最多等 3 秒，读不到就用游戏内置资源），再挂载页面
// React 18 并发模式的挂载方式：createRoot(容器).render(元素)
loadRemoteAssets().then(() => ReactDOM.createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <GlobalContextProvider>

      {/* 入场引导弹窗：没装钱包 / 没连接 / 网络不对 / 没有 02 时挡在页面上提示 */}
      <OnboardModal />

      <Routes>
        {/* "/" 首页：3D 背景、玩法介绍、「开始游戏」（前端美化第 1 步） */}
        <Route path="/" element={<Landing />} />
        {/* "/register" 注册页：输入昵称并注册成为玩家（原来的首页） */}
        <Route path="/register" element={<Register />} />
        {/* "/avatar" 选择小人：3D 展示台，预览各款小人的动作（前端美化第 2 步） */}
        <Route path="/avatar" element={<AvatarPage />} />
        {/* "/create-battle" 选卡组、开房、等人加入 */}
        <Route path="/create-battle" element={<CreateBattle />} />
        {/* "/join-battle" 选卡组、加入别人的房间 */}
        <Route path="/join-battle" element={<JoinBattle />} />
        {/* "/card-pool" 卡池：免费领管理员投放的卡，每个卡种限量（三项调整第 5 步） */}
        <Route path="/card-pool" element={<CardPool />} />
        {/* "/battle/:matchId" 对战页（对战改造第 4 步：房间按编号区分，名字可以重复，所以路由参数从房间名换成编号） */}
        <Route path="/battle/:matchId" element={<Battle />} />
        {/* "/training" 训练场：选卡组、选对手，和 NPC 练习；"/training/:matchId" 训练局（同一个 3D 对战页，不上链。训练场第 6 步，11-06） */}
        <Route path="/training" element={<Training />} />
        <Route path="/training/:matchId" element={<TrainingBattle />} />
        <Route path="/battleground" element={<Battleground />} />
      </Routes>

    </GlobalContextProvider>
  </BrowserRouter>,
));
