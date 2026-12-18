const staff = require('../../../utils/staff');

function priceText(cents) {
  return String(Math.round(Number(cents || 0) / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

Page({
  data: {
    loading: true,
    error: '',
    items: []
  },

  onShow() {
    if (!staff.guard()) return;
    this.load();
  },

  async load() {
    this.setData({ loading: true, error: '' });
    try {
      const data = await staff.get('/api/admin/rituals', {}, { silent: true });
      const items = (data.items || []).map((item) => {
        const pkg = item.package || {};
        const detail = item.detail || {};
        return {
          key: pkg.key,
          name: pkg.name,
          rankLabel: pkg.rankLabel,
          priceText: priceText(pkg.price),
          priceNote: pkg.priceNote || '',
          status: detail.status || 'draft',
          statusText: detail.status === 'published' ? '已发布' : '草稿',
          updatedAt: detail.updatedAt || ''
        };
      });
      this.setData({ loading: false, items });
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '套餐详情加载失败' });
    }
  },

  onRetry() {
    this.load();
  },

  openEdit(e) {
    const key = e.currentTarget.dataset.key;
    if (!key) return;
    wx.navigateTo({ url: '/packageMerchant/pages/ritual-edit/index?key=' + encodeURIComponent(key) });
  }
});
