const staff = require('../../../utils/staff');
const ui = require('../../../utils/ui');

function sessionLost(e) {
  return !!e && (e.status === 401 || e.code === 'UNAUTHORIZED');
}

function emptyErrors() {
  return { old: '', next: '', confirm: '' };
}

Page({
  data: {
    staff: { name: '', phone: '', role: '' },
    pwd: { old: '', next: '', confirm: '' },
    errors: emptyErrors(),
    saving: false
  },

  onShow() {
    if (!staff.guard()) return;
    this.syncStaff();
    if (!this._loaded) {
      this._loaded = true;
      this.refreshStaff();
    }
  },

  syncStaff() {
    const s = staff.getStaff();
    this.setData({
      staff: {
        name: (s && s.name) || '',
        phone: (s && s.phone) || '',
        role: (s && s.role) || ''
      }
    });
  },

  refreshStaff() {
    const self = this;
    staff
      .me()
      .then(function (s) {
        if (!s) return;
        self.setData({
          staff: { name: s.name || '', phone: s.phone || '', role: s.role || '' }
        });
      })
      .catch(function (e) {
        if (sessionLost(e)) staff.logout();
      });
  },

  onPwdInput(e) {
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    const patch = { ['pwd.' + field]: e.detail.value };
    if (this.data.errors[field]) patch['errors.' + field] = '';
    this.setData(patch);
  },

  validate() {
    const pwd = this.data.pwd;
    const errors = emptyErrors();

    if (!pwd.old) errors.old = '请输入原密码';

    if (!pwd.next) {
      errors.next = '请输入新密码';
    } else if (pwd.next.length < 8 || pwd.next.length > 32) {
      errors.next = '新密码需 8~32 位';
    } else if (!/[A-Za-z]/.test(pwd.next) || !/\d/.test(pwd.next)) {
      errors.next = '新密码需同时包含字母和数字';
    } else if (pwd.next === pwd.old) {
      errors.next = '新密码不能与原密码相同';
    }

    if (!pwd.confirm) errors.confirm = '请再次输入新密码';
    else if (pwd.confirm !== pwd.next) errors.confirm = '两次输入的新密码不一致';

    this.setData({ errors: errors });

    const order = ['old', 'next', 'confirm'];
    for (let i = 0; i < order.length; i++) {
      if (errors[order[i]]) {
        ui.toast(errors[order[i]]);
        return false;
      }
    }
    return true;
  },

  onChangePassword() {
    if (this.data.saving) return;
    if (!this.validate()) return;
    const self = this;
    this.setData({ saving: true });
    return staff
      .changePassword(this.data.pwd.old, this.data.pwd.next)
      .then(function () {
        // staff.changePassword 已用返回的新 token 覆盖本地登录态
        self.setData({ saving: false, pwd: { old: '', next: '', confirm: '' }, errors: emptyErrors() });
        self.syncStaff();
        ui.toast('密码已更新，旧密码已失效');
      })
      .catch(function (e) {
        self.setData({ saving: false });
        if (sessionLost(e)) {
          staff.logout();
          return;
        }
        ui.toast((e && e.message) || '修改密码失败，请稍后重试');
      });
  },

  onLogout() {
    return ui
      .confirm({
        title: '退出登录',
        content: '退出后需要重新输入手机号与密码登录商家端，确定退出吗？',
        confirmText: '退出',
        confirmColor: '#B3372E'
      })
      .then(function (ok) {
        if (ok) staff.logout();
      });
  },

  onBackToSales() {
    wx.switchTab({ url: '/pages/mine/index' });
  }
});
