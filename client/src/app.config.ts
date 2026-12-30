export default defineAppConfig({
  pages: [
    'pages/index/index',
    'pages/detail/detail',
    'pages/mine/mine',
    'pages/history/history',
    'pages/search/search',
    'pages/chat/chat',
    'pages/outfit/outfit',
    'pages/cart/cart',
    'pages/orders/orders',
  ],
  tabBar: {
    color: '#999999',
    selectedColor: '#ff4d6a',
    backgroundColor: '#ffffff',
    borderStyle: 'black',
    list: [
      {
        pagePath: 'pages/index/index',
        text: 'Home',
        iconPath: './assets/tabbar/home.png',
        selectedIconPath: './assets/tabbar/home-active.png',
      },
      {
        pagePath: 'pages/chat/chat',
        text: 'Assistant',
        iconPath: './assets/tabbar/chat.png',
        selectedIconPath: './assets/tabbar/chat-active.png',
      },
      {
        pagePath: 'pages/mine/mine',
        text: 'Me',
        iconPath: './assets/tabbar/mine.png',
        selectedIconPath: './assets/tabbar/mine-active.png',
      },
    ],
  },
  window: {
    backgroundTextStyle: 'light',
    navigationBarBackgroundColor: '#fff',
    navigationBarTitleText: 'Fashion Mall',
    navigationBarTextStyle: 'black',
  },
})
