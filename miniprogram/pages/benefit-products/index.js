const api = require('../../utils/api');

function moneyText(cents) {
  const value = Number(cents || 0) / 100;
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function decorateProduct(item, coupon) {
  const product = Object.assign({}, item);
  product.priceText = moneyText(item.price);
  product.discountedText =
    coupon && coupon.discountType === 'free' ? '免费' : moneyText(item.discountedPrice);
  product.hasDiscount = Number(item.discountedPrice) !== Number(item.price);
  return product;
}

Page({
  data: {
    loading: true,
    error: '',
    couponId: 0,
    title: '适用产品',
    coupon: null,
    items: [],
    total: 0,
    page: 1,
    hasMore: false
  },

  onLoad(options) {
    const couponId = Number(options && options.couponId) || 0;
    const title = options && options.title ? decodeURIComponent(options.title) : '适用产品';
    this.setData({ couponId, title });
    this.load(true);
  },

  async load(reset) {
    if (this.requesting) return;
    if (!this.data.couponId) {
      this.setData({ loading: false, error: '缺少优惠信息，请返回重试' });
      return;
    }
    this.requesting = true;
    const page = reset ? 1 : this.data.page + 1;
    if (reset) this.setData({ loading: true, error: '' });
    try {
      const data = await api.get(
        '/api/sales/benefits/' + this.data.couponId + '/products',
        { page, pageSize: 20 },
        { silent: true }
      );
      const items = ((data && data.items) || []).map((item) => decorateProduct(item, data.coupon));
      const merged = reset ? items : this.data.items.concat(items);
      const total = Number((data && data.total) || 0);
      this.setData({
        loading: false,
        error: '',
        coupon: data.coupon || null,
        items: merged,
        total,
        page,
        hasMore: merged.length < total
      });
    } catch (e) {
      if (reset) {
        this.setData({ loading: false, error: (e && e.message) || '产品加载失败' });
      }
    } finally {
      this.requesting = false;
    }
  },

  onReachBottom() {
    if (this.data.hasMore && !this.requesting) this.load(false);
  },

  onRetry() {
    this.load(true);
  },

  onProduct(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!id) return;
    wx.navigateTo({ url: '/pages/product-detail/index?id=' + id });
  },

  onBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) wx.navigateBack({ delta: 1 });
    else wx.switchTab({ url: '/pages/home/index' });
  }
});
