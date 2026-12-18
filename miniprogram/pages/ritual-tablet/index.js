const api = require('../../utils/api');
const rituals = require('../../utils/rituals');

function windowInfo() {
  try {
    return wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
  } catch (e) {
    return {};
  }
}

Page({
  data: {
    loading: true,
    loadError: '',
    items: [],
    statusBarHeight: 20,
    headerTop: 26,
    headerHeight: 32,
    menuRight: 96,
    windowHeight: 375,
    bodyHeight: 309
  },

  onLoad() {
    this.measure();
    this.load();
  },

  onResize() {
    this.measure();
  },

  measure() {
    const info = windowInfo();
    const statusBarHeight = Number(info.statusBarHeight) || 20;
    const windowWidth = Number(info.windowWidth) || 812;
    const windowHeight = Number(info.windowHeight) || 375;
    let menu = null;
    try {
      menu = wx.getMenuButtonBoundingClientRect ? wx.getMenuButtonBoundingClientRect() : null;
    } catch (e) {}
    const headerTop = menu && Number(menu.top) ? Number(menu.top) : statusBarHeight + 6;
    const headerHeight = menu && Number(menu.height) ? Number(menu.height) : 32;
    const menuRight =
      menu && Number(menu.left) ? Math.max(12, windowWidth - Number(menu.left) + 8) : 96;
    this.setData({
      statusBarHeight,
      headerTop,
      headerHeight,
      menuRight,
      windowHeight,
      bodyHeight: Math.max(240, windowHeight - headerTop - headerHeight - 8)
    });
  },

  async load() {
    if (this.requesting) return;
    this.requesting = true;
    this.setData({ loading: true, loadError: '' });
    try {
      const data = await api.get('/api/rituals', {}, { silent: true });
      this.setData({
        loading: false,
        items: ((data && data.items) || []).map(rituals.decoratePackage)
      });
    } catch (e) {
      this.setData({
        loading: false,
        loadError: (e && e.message) || '礼遇内容加载失败，请稍后重试'
      });
    } finally {
      this.requesting = false;
    }
  },

  onRetry() {
    this.load();
  },

  exitTablet() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack({ delta: 1 });
      return;
    }
    wx.switchTab({ url: '/pages/ritual/index' });
  },

  openDetail(e) {
    const key = e.currentTarget.dataset.key;
    if (!key) return;
    wx.navigateTo({ url: '/pages/ritual-detail-tablet/index?key=' + encodeURIComponent(key) });
  }
});
