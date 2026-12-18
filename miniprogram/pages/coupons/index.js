const auth = require('../../utils/auth');
const ui = require('../../utils/ui');

function discountLabel(coupon) {
  if (coupon.discountType === 'percent') {
    const v = Number(coupon.discountValue) / 10;
    return (Number.isInteger(v) ? v : v.toFixed(1)) + '折';
  }
  if (coupon.discountType === 'amount') {
    return '立减 ¥' + (Number(coupon.discountValue) / 100).toFixed(2);
  }
  if (coupon.discountType === 'free') return '免费';
  return coupon.productText || '专属优惠';
}

Page({
  data: {
    loading: true,
    needLogin: false,
    error: '',
    coupons: [],
    selected: null,
    showSheet: false
  },

  onShow() {
    if (!auth.isLoggedIn()) {
      this.setData({ loading: false, needLogin: true, error: '', coupons: [] });
      return;
    }
    this.setData({ needLogin: false });
    this.load();
  },

  async load() {
    if (!auth.isLoggedIn()) {
      this.setData({ loading: false, needLogin: true });
      return;
    }
    this.setData({ loading: true, error: '' });
    try {
      const list = await auth.coupons();
      this.setData({
        loading: false,
        coupons: list.map((item) =>
          Object.assign({}, item, {
            discountLabel: discountLabel(item),
            usable: item.status === 'active' && item.assignmentStatus === 'active'
          })
        )
      });
    } catch (e) {
      if (e && (e.status === 401 || e.code === 'UNAUTHORIZED')) {
        this.setData({ loading: false, needLogin: true, error: '', coupons: [] });
        return;
      }
      this.setData({ loading: false, error: (e && e.message) || '卡券加载失败' });
    }
  },

  onGoLogin() {
    wx.switchTab({ url: '/pages/mine/index' });
  },

  onRetry() {
    this.load();
  },

  onOpen(e) {
    const id = e.currentTarget.dataset.id;
    const selected = this.data.coupons.filter((item) => String(item.id) === String(id))[0] || null;
    if (!selected) return;
    this.setData({ selected, showSheet: true });
  },

  onClose() {
    this.setData({ showSheet: false });
  },

  onCopyInvite() {
    const user = auth.current();
    if (!user || !user.inviteCode) return;
    wx.setClipboardData({ data: user.inviteCode, success: () => ui.toast('邀请码已复制') });
  }
});
