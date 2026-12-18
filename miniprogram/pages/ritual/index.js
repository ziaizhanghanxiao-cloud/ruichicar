const api = require('../../utils/api');
const rituals = require('../../utils/rituals');

Page({
  data: {
    loading: true,
    loadError: '',
    items: []
  },

  onLoad() {
    this.load();
  },

  onShow() {
    const tabBar = this.getTabBar && this.getTabBar();
    if (tabBar) tabBar.setData({ selected: 2, hidden: false });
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

  openDetail(e) {
    const key = e.currentTarget.dataset.key;
    if (!key) return;
    wx.navigateTo({ url: '/pages/ritual-detail/index?key=' + encodeURIComponent(key) });
  },

  openTablet() {
    wx.navigateTo({ url: '/pages/ritual-tablet/index' });
  }
});
