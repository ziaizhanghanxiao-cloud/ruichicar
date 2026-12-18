const rituals = require('../../utils/rituals');

Page({
  data: {
    loading: true,
    loadError: '',
    key: '',
    title: '',
    blocks: [],
    hasContent: false
  },

  onLoad(options) {
    const key = (options && options.key) || '';
    this.setData({ key });
    if (!key) {
      this.setData({ loading: false, loadError: '缺少套餐信息，请返回重试' });
      return;
    }
    this.load();
  },

  async load() {
    if (this.requesting) return;
    this.requesting = true;
    this.setData({ loading: true, loadError: '' });
    try {
      const data = await rituals.loadDetail(this.data.key);
      this.setData({
        loading: false,
        title: data.title,
        blocks: data.blocks,
        hasContent: data.blocks.length > 0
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
    const urls = this.data.blocks
      .filter((block) => block.type === 'image' && block.displayUrl)
      .map((block) => block.displayUrl);
    wx.previewImage({ current: url, urls });
  }
});
