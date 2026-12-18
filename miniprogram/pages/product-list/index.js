const api = require('../../utils/api');
const store = require('../../utils/store');

Page({
  data: {
    loading: true,
    error: '',
    title: '产品列表',
    items: [],
    total: 0,
    page: 1,
    hasMore: false,
    serviceTypeId: 0,
    brandId: 0,
    vehicleModelId: 0
  },

  onLoad(options) {
    const serviceTypeId = Number(options && options.serviceTypeId) || 0;
    const brandId = Number(options && options.brandId) || 0;
    const title = options && options.title ? decodeURIComponent(options.title) : '产品列表';
    const vehicle = store.getVehicle();
    this.setData({
      serviceTypeId,
      brandId,
      title,
      vehicleModelId: vehicle && vehicle.modelId ? vehicle.modelId : 0
    });
    this.load(true);
  },

  async load(reset) {
    if (this.loading) return;
    this.loading = true;
    const page = reset ? 1 : this.data.page + 1;
    if (reset) this.setData({ loading: true, error: '' });
    try {
      const params = { page, pageSize: 20 };
      if (this.data.serviceTypeId) params.serviceTypeId = this.data.serviceTypeId;
      if (this.data.brandId) params.brandId = this.data.brandId;
      if (this.data.vehicleModelId) params.vehicleModelId = this.data.vehicleModelId;
      const result = await api.get('/api/products', params, { silent: true });
      const items = ((result && result.items) || []).slice().sort(
        (a, b) => Number(a.price || 0) - Number(b.price || 0)
      );
      const total = Number((result && result.total) || 0);
      const merged = (reset ? items : this.data.items.concat(items)).slice().sort(
        (a, b) => Number(a.price || 0) - Number(b.price || 0)
      );
      this.setData({
        loading: false,
        items: merged,
        total,
        page,
        hasMore: merged.length < total
      });
    } catch (e) {
      if (reset) this.setData({ loading: false, error: (e && e.message) || '产品加载失败' });
    } finally {
      this.loading = false;
    }
  },

  onReachBottom() {
    if (this.data.hasMore) this.load(false);
  },

  onRetry() {
    this.load(true);
  },

  onProduct(e) {
    const id = e.detail && e.detail.id;
    if (!id) return;
    wx.navigateTo({ url: '/pages/product-detail/index?id=' + id });
  },

  onBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) wx.navigateBack({ delta: 1 });
    else wx.switchTab({ url: '/pages/products/index' });
  }
});
