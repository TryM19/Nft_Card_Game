/** @type {import('tailwindcss').Config} */
// 配色和游戏前端 client/tailwind.config.cjs 保持一致
module.exports = {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        siteblack: '#131519',
        siteDimBlack: '#191d23',
        siteViolet: '#7f46f0',
        siteWhite: '#9eacc7',
      },
    },
  },
  plugins: [],
};
