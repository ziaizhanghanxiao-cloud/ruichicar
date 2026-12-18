const staff = require('../../../utils/staff');
const format = require('../../../utils/format');

const HOME_URL = '/packageMerchant/pages/home/index';

Page({
  data: {
    phone: '',
    password: '',
    showPwd: false,
    submitting: false,
    phoneError: '',
    passwordError: '',
    errorMessage: ''
  },

  onShow() {
    // 已登录（含会话恢复）直接进入工作台，避免重复输入账号
    if (this.redirecting) return;
    if (staff.isLoggedIn()) {
      this.redirecting = true;
      wx.reLaunch({ url: HOME_URL });
    }
  },

  onPhoneInput(e) {
    this.setData({
      phone: (e.detail.value || '').replace(/\s/g, ''),
      phoneError: '',
      errorMessage: ''
    });
  },

  onPasswordInput(e) {
    this.setData({ password: e.detail.value || '', passwordError: '', errorMessage: '' });
  },

  onTogglePwd() {
    this.setData({ showPwd: !this.data.showPwd });
  },

  validate() {
    const phone = (this.data.phone || '').trim();
    const password = this.data.password || '';
    let phoneError = '';
    let passwordError = '';
    if (!phone) phoneError = '请输入登录手机号';
    else if (!format.isValidPhone(phone)) phoneError = '请输入正确的 11 位手机号';
    if (!password) passwordError = '请输入登录密码';
    else if (password.length > 64) passwordError = '密码最多 64 位';
    this.setData({ phoneError, passwordError });
    return !phoneError && !passwordError;
  },

  onForgot() {
    wx.showModal({
      title: '忘记密码',
      content: '请联系门店老板，在商家工作台「员工账号」中为你重置密码。',
      showCancel: false,
      confirmText: '知道了'
    });
  },

  onBackToSales() {
    wx.switchTab({ url: '/pages/mine/index' });
  },

  onSubmit() {
    if (this.data.submitting) return;
    if (!this.validate()) return;
    const phone = (this.data.phone || '').trim();
    const password = this.data.password || '';
    this.setData({ submitting: true, errorMessage: '' });
    staff
      .login(phone, password)
      .then(() => {
        this.redirecting = true;
        wx.reLaunch({ url: HOME_URL });
      })
      .catch((err) => {
        const message = (err && err.message) || '登录失败，请稍后重试';
        this.setData({ submitting: false, errorMessage: message });
        wx.showToast({ title: message, icon: 'none', duration: 2200 });
      });
  }
});
