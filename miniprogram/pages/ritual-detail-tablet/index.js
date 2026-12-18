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
    key: '',
    title: '',
    textBlocks: [],
    imageBlocks: [],
    hasContent: false,
    hasImages: false,
    statusBarHeight: 20,
    headerHeight: 38,
    contentHeight: 300
  },

  onLoad(options) {
    const key = (options && options.key) || '';
    this.setData({ key });
    this.measure();
    if (!key) {
      this.setData({ loading: false, loadError: '缺少套餐信息，请返回重试' });
      return;
    }
    this.load();
  },

  onResize() {
    this.measure();
  },

  measure() {
    const info = windowInfo();
    const statusBarHeight = Number(info.statusBarHeight) || 20;
    const windowHeight = Number(info.windowHeight) || 375;
    const headerHeight = 38;
    this.setData({
      statusBarHeight,
      headerHeight,
      contentHeight: Math.max(240, windowHeight - statusBarHeight - headerHeight)
    });
  },

  onBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack({ delta: 1 });
      return;
    }
    wx.switchTab({ url: '/pages/ritual/index' });
  },

  async load() {
    if (this.requesting) return;
    this.requesting = true;
    this.setData({ loading: true, loadError: '' });
    try {
      const data = await rituals.loadDetail(this.data.key);
      const blocks = data.blocks || [];
      this.setData({
        loading: false,
        title: data.title,
        textBlocks: blocks.filter((block) => block.type !== 'image'),
        imageBlocks: blocks.filter((block) => block.type === 'image' && block.displayUrl),
        hasContent: blocks.length > 0,
        hasImages: blocks.some((block) => block.type === 'image' && block.displayUrl)
      });
    } catch (e) {
      this.setData({
        loading: false,
        loadError: (e && e.message) || '套餐详情加载失败，请稍后重试'
      });
    } finally {
      this.requesting = false;
    }
  },

  onRetry() {
    this.load();
  },

  onPreviewImage(e) {
    const url = e.currentTarget.dataset.url;
    if (!url) return;
    wx.previewImage({ current: url, urls: this.data.imageBlocks.map((block) => block.displayUrl) });
  }
});
