const api = require('../../utils/api');

Page({
  data: {
    loading: true,
    loadError: '',
    productId: 0,
    product: null,
    coverUrl: '',
    brandName: '',
    serviceTypeName: '',
    specs: [],
    hasSpecs: false,
    skeletonRows: [0, 1, 2, 3, 4, 5]
  },

  onLoad(options) {
    const productId = Number(options && options.id) || 0;
    this.setData({ productId });
    if (!productId) {
      this.setData({ loading: false, loadError: '缺少产品信息，请返回上一页重试' });
      return;
    }
    this.load();
  },

  async load() {
    if (this.requesting) return;
    this.requesting = true;
    this.setData({ loading: true, loadError: '' });
    try {
      const product = await api.get('/api/products/' + this.data.productId, {}, { silent: true });
      this.applyProduct(product);
    } catch (e) {
      this.setData({ loading: false, loadError: (e && e.message) || '参数加载失败，请稍后重试' });
    } finally {
      this.requesting = false;
    }
  },

  applyProduct(product) {
    const specs = ((product && product.specs) || []).map((spec, index) => ({
      key: 'spec-' + index,
      label: spec.label || '',
      value: spec.value || ''
    }));
    const coverUrl = product && product.cover && product.cover.url ? product.cover.url : '';
    this.setData({
      loading: false,
      loadError: '',
      product: product ? { id: product.id, name: product.name || '' } : null,
      coverUrl,
      brandName: (product && product.brandName) || '',
      serviceTypeName: (product && product.serviceTypeName) || '',
      specs,
      hasSpecs: specs.length > 0
    });
  },

  onRetry() {
    this.load();
  },

  onBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack({ delta: 1 });
    } else {
      wx.switchTab({ url: '/pages/home/index' });
    }
  }
});
