const api = require('../../utils/api');
const store = require('../../utils/store');

Page({
  data: {
    keyword: '',
    loading: false,
    loadingMore: false,
    searched: false,
    error: '',
    items: [],
    total: 0,
    page: 1,
    hasMore: false,
    vehicleModelId: 0
  },

  onLoad() {
    this.syncVehicle();
  },

  onShow() {
    this.syncVehicle();
  },

  onUnload() {
    if (this.timer) clearTimeout(this.timer);
  },

  syncVehicle() {
    const vehicle = store.getVehicle();
    this.setData({ vehicleModelId: vehicle && vehicle.modelId ? vehicle.modelId : 0 });
  },

  onInput(e) {
    const keyword = e.detail.value || '';
    this.setData({ keyword });
    if (this.timer) clearTimeout(this.timer);
    if (!keyword.trim()) {
      this.searchSeq = (this.searchSeq || 0) + 1;
      this.setData({ items: [], total: 0, searched: false, error: '', hasMore: false, page: 1 });
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.search(true);
    }, 300);
  },

  onConfirm() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.search(true);
  },

  async search(reset) {
    const keyword = String(this.data.keyword || '').trim();
    if (!keyword) return;
    const page = reset ? 1 : this.data.page + 1;
    if (!reset && (this.data.loadingMore || !this.data.hasMore)) return;
    const seq = (this.searchSeq || 0) + 1;
    this.searchSeq = seq;
    if (reset) this.setData({ loading: true, searched: true, error: '' });
    else this.setData({ loadingMore: true });
    try {
      const params = { keyword, page, pageSize: 20 };
      if (this.data.vehicleModelId) params.vehicleModelId = this.data.vehicleModelId;
      const result = await api.get('/api/products', params, { silent: true });
      if (this.searchSeq !== seq) return;
      const more = (result && result.items) || [];
      const total = Number((result && result.total) || 0);
      const items = (reset ? more : this.data.items.concat(more)).slice().sort(
        (a, b) => Number(a.price || 0) - Number(b.price || 0)
      );
      this.setData({
        loading: false,
        loadingMore: false,
        items,
        total,
        page,
        hasMore: items.length < total
      });
    } catch (e) {
      if (this.searchSeq !== seq) return;
      if (reset) {
        this.setData({ loading: false, error: (e && e.message) || '搜索失败，请重试' });
      } else {
        this.setData({ loadingMore: false });
      }
    }
  },

  onReachBottom() {
    if (this.data.searched && this.data.hasMore) this.search(false);
  },

  onClear() {
    if (this.timer) clearTimeout(this.timer);
    this.searchSeq = (this.searchSeq || 0) + 1;
    this.setData({ keyword: '', items: [], total: 0, searched: false, error: '', hasMore: false, page: 1 });
  },

  onCancel() {
    const pages = getCurrentPages();
    if (pages.length > 1) wx.navigateBack({ delta: 1 });
    else wx.switchTab({ url: '/pages/products/index' });
  },

  onProduct(e) {
    const id = e.detail && e.detail.id;
    if (!id) return;
    wx.navigateTo({ url: '/pages/product-detail/index?id=' + id });
  },

  onRetry() {
    this.search(true);
  }
});
