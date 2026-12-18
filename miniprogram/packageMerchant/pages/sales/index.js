const staff = require('../../../utils/staff');
const ui = require('../../../utils/ui');

Page({
  data: {
    loading: true,
    error: '',
    items: [],
    showSheet: false,
    current: null,
    coupons: [],
    saving: false
  },

  onShow() {
    if (!staff.guard()) return;
    this.load();
  },

  async load() {
    this.setData({ loading: true, error: '' });
    try {
      const data = await staff.get('/api/admin/sales', {}, { silent: true });
      this.setData({ loading: false, items: data.items || [] });
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '销售列表加载失败' });
    }
  },

  onRetry() {
    this.load();
  },

  async openSales(e) {
    const id = Number(e.currentTarget.dataset.id);
    try {
      const data = await staff.get(`/api/admin/sales/${id}/coupons`, {}, { silent: true });
      this.setData({
        showSheet: true,
        current: data.sales,
        coupons: data.coupons || []
      });
    } catch (err) {
      ui.toast((err && err.message) || '加载失败');
    }
  },

  onClose() {
    if (this.data.saving) return;
    this.setData({ showSheet: false });
  },

  toggleCoupon(e) {
    const id = Number(e.currentTarget.dataset.id);
    const coupons = this.data.coupons.map((item) =>
      Number(item.id) === id ? Object.assign({}, item, { assigned: !item.assigned }) : item
    );
    this.setData({ coupons });
  },

  async onSave() {
    if (this.data.saving || !this.data.current) return;
    const couponIds = this.data.coupons.filter((item) => item.assigned).map((item) => item.id);
    this.setData({ saving: true });
    try {
      await staff.put(`/api/admin/sales/${this.data.current.id}/coupons`, { couponIds }, { silent: true });
      this.setData({ saving: false, showSheet: false });
      ui.toast('已保存', { icon: 'success' });
      this.load();
    } catch (e) {
      this.setData({ saving: false });
      ui.toast((e && e.message) || '保存失败');
    }
  }
});
