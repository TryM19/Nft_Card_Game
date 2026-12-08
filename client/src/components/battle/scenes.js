/**
 * 对战场景（UI 重构 3.1，2026-11-09，docs/UI重构-进度.md）
 * 用户 11-09 选了「灵契仙山」「江湖客栈」两个场景，要能切换；布局统一用仙山那一版，先做仙山。
 * 这里只放每个场景的数据（名字、颜色、灯光、雾），3D 环境在 environments/ 下面；以后界面的材质（3.2）也从这里取。
 *   - id：存在全局状态和 localStorage 的 battleGround 里（换战场页选的）
 *   - ready：做好了没有；没做好的在换战场页上显示「制作中」，选不了
 *   - colors.me / colors.them：我这边、对方的标记色（场地边上的弧线、以后的卡牌描边）
 *   - colors.gold / colors.ink：五行阵的线条（相生是金线，相克是墨线）
 *   - elements：五行的颜色（牌、石柱、阵上的五个点）
 *   - page：3D 画面还没出来时页面底色（和雾的颜色接上）
 *   - fog：远处的雾；light：天光、主光、补光、环境反射，shadows 为 true 时太阳投影子（11-10）；
 *     skyColors 有的话环境反射用户外天光（天、地平线、地、太阳的颜色，11-10 第二次细化），没有就用「房间」环境
 *   - ui（11-10，UI 重构 3.2）：对战页界面的材质颜色——玉（jade 深浅三档）、羊脂玉（suet）、黑漆（lacquer）、金线（gold）、
 *     朱砂（cinnabar，对方和警告用）、绢（silk，回合轴）、墨（ink，浅底上的字）、压在黑漆上的字（onLacquer）；
 *     meHi / meDeep、themHi / themDeep 是我方 / 对方标记色的亮暗两档（血量玉璧用）。界面的样式表只认这些颜色（hud/theme.js 写成 CSS 变量）
 *   - terms（11-10）：这个场景里的叫法——commit 主按钮上的字、committed 盖了以后的字、revealed 亮了以后的字、stamp 回合轴上的小印。
 *     11-11（用户：「立契」这个按钮直接改成「盖牌」）：仙山不再用「立契 / 契成 / 契」，两个场景都用规则里的说法
 *   - celebrate（11-12，UI 重构 3.4）：赢了以后满屏飘的小片的颜色（hud/EndScreen）——仙山是桃花瓣（比台子外面飘的那些深一点，
 *     落在浅色的云海上也看得清），客栈先填红纸屑，3.5 做客栈时再细调；混在里面的金箔用 ui 的金色
 * 教程带来的四张图片战场（bg-astral 等）不再用于对战页：存着旧 id 的浏览器自动换成默认的仙山（sceneOf）。
 */

// 五行按相生的顺序排：木生火、火生土、土生金、金生水、水生木
export const ELEMENT_ORDER = ['木', '火', '土', '金', '水'];

// 五行的颜色：金偏白、木青绿、水深蓝、火朱红、土赭黄
const WUXING_COLORS = {
  金: '#E3E5E8',
  木: '#3F8A4A',
  水: '#23466E',
  火: '#C2452D',
  土: '#B08A3E',
};

export const SCENES = [
  {
    id: 'xianshan',
    name: '灵契仙山',
    intro: '云海上的仙山石台，中间刻着五行阵',
    ready: true,
    colors: {
      me: '#3E8E7E',
      them: '#C2452D',
      gold: '#C9A24A',
      ink: '#2B302D',
    },
    elements: WUXING_COLORS,
    ui: {
      jade: '#3E8E7E',
      jadeHi: '#9AD4C2',
      jadeDeep: '#1F5A4E',
      suet: '#EEF3EC',
      suetShade: '#C8D8CC',
      suetDeep: '#93AC9D',
      lacquer: '#1C1A1A',
      lacquerHi: '#383330',
      lacquerDeep: '#100F0F',
      gold: '#C9A24A',
      goldHi: '#EBD08C',
      goldDeep: '#8C6B25',
      cinnabar: '#C2452D',
      cinnabarHi: '#F0937A',
      cinnabarDeep: '#8E2B1D',
      silk: '#E4EEE5',
      silkShade: '#C7D8CB',
      ink: '#1F2623',
      inkSoft: '#48564F',
      onLacquer: '#F1EAD8',
      onLacquerSoft: '#BFB69F',
      meHi: '#9AD4C2',
      meDeep: '#1F5A4E',
      themHi: '#F0937A',
      themDeep: '#8E2B1D',
    },
    terms: { commit: '盖牌', committed: '已盖', revealed: '已亮', stamp: '盖' },
    celebrate: ['#F0A6B8', '#E27F98', '#F7CBD5'],
    page: 'linear-gradient(180deg, #DCE6EA 0%, #C9DCE3 55%, #E9DDD0 100%)',
    fog: { color: '#D9E4EA', near: 22, far: 64 },
    light: {
      sky: '#E3EEF4',
      ground: '#6F756F',
      hemi: 0.75,
      sun: '#FFE6C8',
      sunIntensity: 1.9,
      sunPosition: [-6, 10, -3],
      fill: '#CFE3EE',
      fillIntensity: 0.35,
      fillPosition: [5, 6, 8],
      env: 0.55,
      skyColors: { top: '#8FB9D2', horizon: '#F3E4D4', bottom: '#7F857F', sun: '#FFE2B8' },
      shadows: true,
    },
  },
  {
    id: 'kezhan',
    name: '江湖客栈',
    intro: '客栈方桌上的雕花漆木棋盒',
    ready: true,
    colors: {
      me: '#4E8C73',
      them: '#962920',
      gold: '#B08A4A',
      ink: '#22140B',
    },
    elements: WUXING_COLORS,
    // 胡桃木面板、朱红漆按钮、黄铜边与暖米色绢纸，由客栈专属样式补上图像纹理。
    ui: {
      jade: '#4E8C73',
      jadeHi: '#A9D6C0',
      jadeDeep: '#27503F',
      suet: '#F1E3C8',
      suetShade: '#DCC59C',
      suetDeep: '#B39B6E',
      lacquer: '#3A2012',
      lacquerHi: '#5A3520',
      lacquerDeep: '#22120A',
      gold: '#B08A4A',
      goldHi: '#E6C98A',
      goldDeep: '#7A5A28',
      cinnabar: '#962920',
      cinnabarHi: '#E88A72',
      cinnabarDeep: '#6B1A14',
      silk: '#F1E3C8',
      silkShade: '#DCC59C',
      ink: '#22140B',
      inkSoft: '#5A4532',
      onLacquer: '#F6E8CF',
      onLacquerSoft: '#C9B391',
      meHi: '#A9D6C0',
      meDeep: '#27503F',
      themHi: '#E88A72',
      themDeep: '#6B1A14',
    },
    terms: { commit: '盖牌', committed: '已盖', revealed: '已亮', stamp: '盖' },
    celebrate: ['#B5302A', '#D9503C', '#E8A24A'],
    page: 'linear-gradient(180deg, #1C110A 0%, #2A180D 60%, #1A0F08 100%)',
    fog: { color: '#1C110A', near: 20, far: 60 },
    light: {
      sky: '#FFE2B8',
      ground: '#2A180D',
      hemi: 0.6,
      sun: '#FFC27A',
      sunIntensity: 1.3,
      sunPosition: [-4, 9, 3],
      fill: '#E3A44A',
      fillIntensity: 0.35,
      fillPosition: [5, 5, 6],
      env: 0.3,
      shadows: true,
    },
  },
];

export const DEFAULT_SCENE_ID = 'xianshan';

/**
 * 按 id 找场景：找不到的（旧的图片战场 bg-astral 等）、还没做好的，都用默认的仙山
 */
export const sceneOf = (id) => (
  SCENES.find((scene) => scene.id === id && scene.ready)
  ?? SCENES.find((scene) => scene.id === DEFAULT_SCENE_ID)
);
