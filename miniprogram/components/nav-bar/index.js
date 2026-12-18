const app = getApp();

Component({
  options: {
    multipleSlots: true,
    styleIsolation: 'apply-shared'
  },
  properties: {
    title: { type: String, value: '' },
    subtitle: { type: String, value: '' },
    back: { type: Boolean, value: false },
    home: { type: Boolean, value: false },
    theme: { type: String, value: 'light' }, // dark | light
    transparent: { type: Boolean, value: false },
    border: { type: Boolean, value: false },
    wordmark: { type: Boolean, value: false },
    large: { type: Boolean, value: false },
    fixed: { type: Boolean, value: true }
  },
  data: {
    statusBarHeight: 20,
    navBarHeight: 44,
    menuRight: 10
  },
  lifetimes: {
    attached() {
      const g = (app && app.globalData) || {};
      this.setData({
        statusBarHeight: g.statusBarHeight || 20,
        navBarHeight: g.navBarHeight || 44,
        menuRight: g.menuRight || 10
      });
    }
  },
  methods: {
    onBack() {
      const pages = getCurrentPages();
      if (pages.length > 1) {
        wx.navigateBack({ delta: 1 });
      } else {
        wx.switchTab({ url: '/pages/home/index' });
      }
    },
    onHome() {
      wx.switchTab({ url: '/pages/home/index' });
    },
    noop() {}
  }
});
