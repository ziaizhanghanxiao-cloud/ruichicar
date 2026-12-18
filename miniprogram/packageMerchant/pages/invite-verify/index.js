const staff = require('../../../utils/staff');
const ui = require('../../../utils/ui');

function money(cents) {
  if (cents === null || cents === undefined) return '';
  return '¥' + (Number(cents) / 100).toFixed(2).replace(/\.00$/, '');
}

Page({
  data: {
    code: '',
    remark: '',
    loading: false,
    error: '',
    result: null
  },

  onCodeInput(e) {
    this.setData({ code: (e.detail.value || '').replace(/\D/g, '').slice(0, 8), error: '', result: null });
  },

  onRemarkInput(e) {
    this.setData({ remark: e.detail.value });
  },

  async onVerify() {
    const code = String(this.data.code || '').trim();
    if (!/^\d{8}$/.test(code)) {
      this.setData({ error: '请输入8位数字邀请码' });
      return;
    }
    if (this.data.loading) return;
    this.setData({ loading: true, error: '', result: null });
    try {
      const data = await staff.post(
        '/api/admin/invite-codes/verify',
        { inviteCode: code, remark: this.data.remark || '' },
        { silent: true },
      );
      const result = Object.assign({}, data, {
        coupons: (data.coupons || []).map((coupon) =>
          Object.assign({}, coupon, {
            showName: !!(coupon.name && coupon.name !== coupon.productText),
            products: (coupon.products || []).map((product) =>
              Object.assign({}, product, {
                originalText: money(product.originalPrice),
                discountedText: money(product.discountedPrice),
                hasDiscount: product.discountedPrice !== product.originalPrice
              })
            )
          })
        )
      });
      this.setData({ loading: false, result });
      ui.toast('核销成功', { icon: 'success' });
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '核销失败' });
    }
  },

  onReset() {
    this.setData({ code: '', remark: '', result: null, error: '' });
  }
});
