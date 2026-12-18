const auth = require('../../utils/auth');
const media = require('../../utils/media');
const staff = require('../../utils/staff');
const ui = require('../../utils/ui');

Page({
  data: {
    loading: false,
    loggingIn: false,
    loggingOut: false,
    agreed: false,
    loginError: '',
    user: null,
    loggedIn: false,
    avatarUrl: '',
    couponCount: 0
  },

  onShow() {
    const tabBar = this.getTabBar && this.getTabBar();
    if (tabBar) tabBar.setData({ selected: 3, hidden: false });
    this.refresh();
  },

  async refresh() {
    if (!auth.isLoggedIn()) {
      this.setData({
        loading: false,
        loggedIn: false,
        user: null,
        avatarUrl: '',
        couponCount: 0
      });
      return;
    }
    const cached = auth.current();
    // 先用本地缓存渲染，避免每次返回「我的」都闪一下
    this.setData({ loading: false, loggedIn: true, user: cached });
    this.applyUser(cached);
    try {
      const user = await auth.refreshMe();
      await this.applyUser(user);
      const coupons = await auth.coupons().catch(() => []);
      this.setData({
        loggedIn: true,
        couponCount: coupons.filter((c) => c.status === 'active' && c.assignmentStatus === 'active').length
      });
    } catch (e) {
      if (e && (e.status === 401 || e.code === 'UNAUTHORIZED')) {
        this.resetToLogin('登录已过期，请重新登录');
      }
    }
  },

  async applyUser(user) {
    let avatarUrl = '';
    if (user && user.avatar && user.avatar.url) {
      avatarUrl = await media.resolve(user.avatar.url).catch(() => '');
    }
    this.setData({ user: user || null, avatarUrl });
  },

  onAgreeChange(e) {
    this.setData({ agreed: !!(e.detail && e.detail.value && e.detail.value.length) });
  },

  async onLogin() {
    if (this.data.loggingIn) return;
    if (!this.data.agreed) {
      ui.toast('请先阅读并同意用户协议与隐私政策');
      return;
    }
    this.setData({ loggingIn: true, loginError: '' });
    try {
      const user = await auth.login({ silent: true });
      this.setData({
        loggingIn: false,
        loading: false,
        loggedIn: true,
        user
      });
      await this.applyUser(user);
      const coupons = await auth.coupons().catch(() => []);
      this.setData({
        couponCount: coupons.filter((c) => c.status === 'active' && c.assignmentStatus === 'active').length
      });
    } catch (e) {
      this.setData({
        loggingIn: false,
        loginError: (e && e.message) || '登录失败，请重试'
      });
    }
  },

  resetToLogin(message) {
    this.setData({
      loading: false,
      loggedIn: false,
      user: null,
      avatarUrl: '',
      couponCount: 0,
      loginError: message || ''
    });
  },

  copyInvite() {
    const code = this.data.user && this.data.user.inviteCode;
    if (!code) return;
    wx.setClipboardData({ data: code, success: () => ui.toast('邀请码已复制') });
  },

  onCoupons() {
    if (!this.data.loggedIn) {
      ui.toast('请先登录');
      return;
    }
    wx.navigateTo({ url: '/pages/coupons/index' });
  },

  onProfile() {
    if (!this.data.loggedIn) {
      ui.toast('请先登录');
      return;
    }
    wx.navigateTo({ url: '/pages/profile/index' });
  },

  onManual() {
    wx.navigateTo({ url: '/pages/manual/index' });
  },

  onDoc(e) {
    const type = e.currentTarget.dataset.type || 'terms';
    wx.navigateTo({ url: '/pages/doc/index?type=' + type });
  },

  onLogout() {
    if (this.data.loggingOut) return;
    ui.confirm({ title: '退出登录', content: '退出后需要再次点击微信登录才能查看邀请码和卡券。', confirmText: '退出登录' }).then(async (ok) => {
      if (!ok) return;
      this.setData({ loggingOut: true });
      await auth.logout();
      this.setData({ loggingOut: false });
      this.resetToLogin('');
      ui.toast('已退出登录');
    });
  },

  onDeleteAccount() {
    ui.confirm({
      title: '注销账号',
      content: '注销后账号、邀请码和卡券权益将停用，且无法再次用当前微信自动创建账号。确定注销？',
      confirmText: '确认注销',
      confirmColor: '#d9534f'
    }).then(async (ok) => {
      if (!ok) return;
      try {
        await auth.deleteAccount();
        this.resetToLogin('账号已注销');
        ui.toast('账号已注销');
      } catch (e) {
        ui.toast((e && e.message) || '注销失败，请稍后重试');
      }
    });
  },

  onMerchant() {
    if (staff.isLoggedIn()) {
      wx.navigateTo({ url: '/packageMerchant/pages/home/index' });
    } else {
      wx.navigateTo({ url: '/packageMerchant/pages/login/index' });
    }
  }
});
