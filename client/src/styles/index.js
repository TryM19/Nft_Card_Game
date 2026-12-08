const styles = {
  // general
  headText: 'font-rajdhani font-bold text-white sm:text-6xl text-4xl',
  normalText: 'font-rajdhani font-normal text-[24px] text-siteWhite',
  footerText: 'font-rajdhani font-medium text-base text-white',
  infoText: 'font-rajdhani font-medium text-lg text-siteViolet cursor-pointer',

  // glassmorphism
  glassEffect: 'bg-white backdrop-filter backdrop-blur-lg bg-opacity-10',

  // hoc page
  // h-screen + overflow-y-auto：index.css 里 body 是 overflow:hidden（整页不能滚）。对战改造第 4 步开房 / 加入页多了选卡组，
  // 矮一点的屏幕一屏放不下，所以让外壳自己当滚动区域（和换战场页一样），否则下面的按钮用鼠标滚轮够不着
  // 11-06（用户：Edge 里往下滑背景图没有了）：外壳只管滚动，左右两栏挪到里面一层 hocLayout（至少一屏高、跟着内容变高）。
  // 原来两栏直接放在外壳里，高度被拉成正好一屏，内容超出一屏时往下滚，下面那截没有黑底也没有大图（露出白色的 body）
  hocContainer: 'h-screen overflow-y-auto relative',
  hocLayout: 'min-h-full flex xl:flex-row flex-col',
  hocContentBox: 'flex flex-1 justify-between bg-siteblack py-8 sm:px-12 px-8 flex-col',
  hocLogo: 'w-[160px] h-[52px] object-contain cursor-pointer',
  hocBodyWrapper: 'flex-1 flex justify-center flex-col xl:mt-0 my-16',

  // join battle page
  joinHeadText: 'font-rajdhani font-semibold text-2xl text-white mb-3',
  joinContainer: 'flex flex-col gap-3 mt-3 mb-5',
  joinBattleTitle: 'font-rajdhani font-normal text-xl text-white',
  joinLoading: 'font-rajdhani font-normal text-xl text-white',

  // battleground page
  // bg-cover/bg-center：背景图按窗口缩放，否则 2560x1440 的原图只露出左上角
  // h-screen + overflow-y-auto：index.css 里 body 是 overflow:hidden（整页不能滚），所以让这个页面自己当滚动区域；
  // safe center：放得下时居中，放不下（比如窄屏 4 张竖排）时改成从顶部排，否则居中溢出的上半截滚不到
  battlegroundContainer: 'h-screen overflow-y-auto [justify-content:safe_center] bg-landing bg-cover bg-center bg-no-repeat flex-col py-12 px-4',
  // 每行 2 张（窄屏 1 张）。容器最大宽度取「原尺寸 2×420+24=864px」和「按屏幕高度能放下两行」中较小的那个：
  // 两行卡牌高 = 100vh - 标题/间距约 196px - 行间距 24px，再按 420:260 换算成宽度 ≈ 161.5vh - 345px；最小 480px
  battleGroundsWrapper: 'flex-wrap gap-6 mt-10 w-full max-w-[min(864px,max(480px,calc(161.5vh_-_345px)))]',
  battleGroundCard: 'w-full sm:w-[calc(50%_-_12px)] aspect-[420/260] p-2 glass-morphism rounded-lg cursor-pointer battle-card',
  battleGroundCardImg: 'w-full h-full object-cover rounded-md',
  battleGroundCardText: 'font-rajdhani font-semibold text-2xl text-white',

  // Game page
  // relative + overflow-hidden：GameInfo 侧边栏收起时用 translate-x-full 藏在右边外面，不裁掉会把页面撑出横向滚动条和白边
  gameContainer: 'relative overflow-hidden w-screen min-h-screen bg-cover bg-no-repeat bg-center flex-col',
  gameMoveBox: 'sm:w-20 w-14 sm:h-20 h-14 rounded-full cursor-pointer border-[2px]',
  gameMoveIcon: 'w-1/2 h-1/w-1/2 object-contain',

  // player info component
  playerImg: 'w-14 h-14 object-contain rounded-full',
  playerHealth: 'flex flex-row bg-white rounded-md p-2 sm:min-w-[512px] min-w-[312px] sm:min-h-[48px] min-h-[40px] bg-opacity-10 backdrop-filter backdrop-blur-lg mx-3',
  playerHealthBar: 'sm:w-4 w-2 sm:h-8 h-6 rounded-sm',
  playerMana: 'w-14 h-14 rounded-full text-white font-rajdhani font-extrabold text-2xl cursor-pointer',
  playerInfo: 'font-rajdhani font-medium',
  playerInfoSpan: 'font-extrabold text-white',

  // card component
  // 卡牌高度跟着屏幕高度走：(屏幕高 - 两个玩家信息和间距约 200px) / 2，最小 160px，最大 335px（原尺寸）；
  // 宽度按原来 260:335 的比例算。container-type 让卡牌里的字号可以用 cqw（卡牌宽度的百分比）跟着缩放
  // -translate-x-[3.6%]：卡牌图片里，卡框只占宽度的 7.6%~99.6%（左边空出来给左上角的蓝色六边形），
  // 卡框中心在 53.6% 处、比图片中心偏右 3.6%。整体左移 3.6% 后卡框正好居中，上下两张卡、玩家信息就能对齐
  cardContainer: 'relative h-[clamp(160px,calc((100vh_-_200px)/2),335px)] aspect-[260/335] -translate-x-[3.6%] [container-type:inline-size] z-0 transition-all',
  cardImg: 'w-full h-full object-contain',
  cardPointContainer: 'absolute w-[15.4%] aspect-square rounded-full bottom-[31.4%]',
  cardPoint: 'font-rajdhani text-[length:max(14px,7.7cqw)] font-bold',
  // left-[3.6%]：名字跟着卡框中心走（卡框中心比图片中心偏右 3.6%），原来写死 left-3(12px)，卡牌缩放后会偏
  cardTextContainer: 'absolute w-full bottom-[13.5%] left-[3.6%]',
  cardText: 'font-rajdhani text-[length:10cqw] font-bold text-white',

  // custom button component
  btn: 'px-4 py-2 rounded-lg bg-siteViolet w-fit text-white font-rajdhani font-bold',

  // custom input component
  label: 'font-rajdhani font-semibold text-2xl text-white mb-3',
  input: 'bg-siteDimBlack text-white outline-none focus:outline-siteViolet p-4 rounded-md sm:max-w-[50%] max-w-full',

  // gameload component
  // fixed：外壳能滚动以后（见 hocContainer），absolute 的等待画面会跟着滚走，改成固定盖满整个窗口
  gameLoadContainer: 'fixed inset-0 z-10 w-full h-screen gameload flex-col',
  gameLoadBtnBox: 'w-full flex justify-end px-8',
  gameLoadText: 'font-rajdhani text-siteWhite text-2xl mt-5 text-center',
  gameLoadPlayersBox: 'flex justify-evenly items-center mt-20',
  gameLoadPlayerImg: 'md:w-36 w-24 md:h-36 h-24 object-contain rounded-full drop-shadow-lg',
  gameLoadPlayerText: 'mt-3 font-rajdhani text-white md:text-xl text-base',
  gameLoadVS: 'font-rajdhani font-extrabold text-siteViolet text-7xl mx-16',

  // gameInfo component
  gameInfoIconBox: 'absolute right-2 top-1/2',
  gameInfoIcon: 'bg-siteViolet w-10 h-10 rounded-md cursor-pointer',
  gameInfoIconImg: 'w-3/5 h-3/5 object-contain invert',
  gameInfoSidebar: 'absolute p-6 right-0 top-0 h-screen rounded-md flex-col transition-all ease-in duration-300',
  gameInfoSidebarCloseBox: 'flex justify-end mb-8',
  gameInfoSidebarClose: 'w-10 h-10 rounded-md bg-siteViolet text-white font-rajdhani font-extrabold text-xl cursor-pointer',
  gameInfoHeading: 'font-rajdhani font-bold text-white text-3xl',
  gameInfoText: 'font-rajdhani font-medium text-white text-xl mb-2',

  // common
  flexCenter: 'flex items-center justify-center',
  flexEnd: 'flex justify-end items-end',
  flexBetween: 'flex justify-between items-center',

  // alert
  info: 'text-blue-700 bg-blue-100 dark:bg-blue-200 dark:text-blue-800',
  success: 'text-green-700 bg-green-100 dark:bg-green-200 dark:text-green-800',
  failure: 'text-red-700 bg-red-100 rounded-lg dark:bg-red-200 dark:text-red-800',
  alertContainer: 'absolute z-10 top-5 left-0 right-0',
  alertWrapper: 'p-4 rounded-lg font-rajdhani font-semibold text-lg ',
  alertIcon: 'flex-shrink-0 inline w-6 h-6 mr-2',

  // modal
  modalText: 'font-rajdhani font-bold text-3xl text-white mb-6 text-center',
};

export default styles;
