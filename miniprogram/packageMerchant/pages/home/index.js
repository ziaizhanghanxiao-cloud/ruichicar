const staff = require('../../../utils/staff');
const format = require('../../../utils/format');
const ui = require('../../../utils/ui');

const BASE_SHORTCUTS = [
  { key: 'vehicles', label: '车型管理', icon: 'car-dark', url: '/packageMerchant/pages/vehicles/index' },
  { key: 'services', label: '服务与品牌', icon: 'sparkle-dark', url: '/packageMerchant/pages/services/index' },
  { key: 'brands', label: '品牌库', icon: 'star-dark', url: '/packageMerchant/pages/brands/index' },
  { key: 'products', label: '产品管理', icon: 'bag-dark', url: '/packageMerchant/pages/products/index' },
  { key: 'store', label: '门店信息', icon: 'store-dark', url: '/packageMerchant/pages/store/index' },
  { key: 'coupons', label: '卡券管理', icon: 'ticket-dark', url: '/packageMerchant/pages/coupons/index' },
  { key: 'rituals', label: '礼遇详情', icon: 'sparkle-dark', url: '/packageMerchant/pages/rituals/index' },
  { key: 'sales', label: '销售管理', icon: 'users-dark', url: '/packageMerchant/pages/sales/index' },
  { key: 'invite', label: '邀请码核销', icon: 'key-dark', url: '/packageMerchant/pages/invite-verify/index' },
  { key: 'logs', label: '操作记录', icon: 'doc-dark', url: '/packageMerchant/pages/operation-logs/index' },
  { key: 'manual', label: '使用手册', icon: 'info-dark', url: '/packageMerchant/pages/manual/index' }
];

const ACTION_LABELS = {
  invite_verify: '邀请码核销',
  coupon_create: '创建卡券',
  coupon_update: '编辑卡券',
  coupon_merge: '合并卡券',
  coupon_migrate_legacy: '旧优惠迁移',
  sales_coupons_update: '调整销售卡券',
  sales_store_update: '销售修改门店',
  sales_delete: '销售注销账号',
  staff_create: '新增员工',
  staff_update: '编辑员工',
  staff_reset_password: '重置员工密码',
  staff_disable: '停用员工',
  content_change: '内容修改'
};

const SETTINGS_URL = '/packageMerchant/pages/settings/index';

function joinParts(parts, sep) {
  return (parts || []).filter(Boolean).join(sep);
}

function timeText(value) {
  if (!value) return '';
  const d = new Date(value);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

Page({
  data: {
    loading: true,
    loadError: '',
    greeting: '你好，店长',
    todayText: '',
    storeName: '门店信息完善中',
    storeMeta: '',
    isOwner: false,
    couponCount: 0,
    verifyToday: 0,
    recent: [],
    shortcuts: BASE_SHORTCUTS
  },

  onShow() {
    if (!staff.guard()) return;
    const current = staff.getStaff();
    const name = (current && current.name) || '店长';
    const isOwner = !!(current && current.role === 'owner');
    this.setData({
      greeting: '你好，' + name,
      todayText: format.todayText(),
      isOwner,
      shortcuts: isOwner
        ? BASE_SHORTCUTS.concat([
            { key: 'staff', label: '员工账号', icon: 'shield-dark', url: '/packageMerchant/pages/staff/index' }
          ])
        : BASE_SHORTCUTS
    });
    this.load().catch(() => {});
  },

  onPullDownRefresh() {
    if (!staff.guard()) {
      wx.stopPullDownRefresh();
      return;
    }
    this.load()
      .then(() => wx.stopPullDownRefresh())
      .catch(() => wx.stopPullDownRefresh());
  },

  onUnload() {
    this.unloaded = true;
  },

  load() {
    return Promise.all([
      staff.get('/api/admin/store', {}, { silent: true }),
      staff.get('/api/admin/workbench', {}, { silent: true })
    ])
      .then(([store, workbench]) => {
        if (this.unloaded) return;
        this.setData({
          loading: false,
          loadError: '',
          storeName: (store && store.name) || '门店信息完善中',
          storeMeta: store ? joinParts([store.hoursText, store.statusText], ' · ') : '',
          couponCount: Number(workbench && workbench.couponCount) || 0,
          verifyToday: Number(workbench && workbench.verifyToday) || 0,
          recent: ((workbench && workbench.recent) || []).slice(0, 5).map((item) => ({
            id: item.id,
            actionLabel: ACTION_LABELS[item.action] || item.action,
            timeText: timeText(item.createdAt),
            content: item.salesNickname
              ? `${item.salesNickname}${item.inviteCode ? ' · ' + item.inviteCode : ''}`
              : item.actorName || item.remark || ''
          }))
        });
      })
      .catch((err) => {
        if (!this.unloaded) {
          this.setData({
            loading: false,
            loadError: (err && err.message) || '工作台数据加载失败，请稍后重试'
          });
        }
        throw err;
      });
  },

  onRetry() {
    this.load().catch(() => {});
  },

  go(url) {
    if (!url) return;
    wx.navigateTo({
      url,
      fail: () => ui.toast('页面打开失败，请稍后重试')
    });
  },

  onShortcutTap(e) {
    this.go(e.currentTarget.dataset.url);
  },

  onVerify() {
    this.go('/packageMerchant/pages/invite-verify/index');
  },

  onBackToSales() {
    wx.switchTab({ url: '/pages/mine/index' });
  },

  onSettings() {
    this.go(SETTINGS_URL);
  },

  onChangePassword() {
    this.go(SETTINGS_URL);
  },

  onLogout() {
    ui.confirm({
      title: '退出登录',
      content: '退出后需要重新输入手机号与密码才能进入工作台。',
      confirmText: '退出登录',
      confirmColor: '#d9534f'
    }).then((ok) => {
      if (!ok) return;
      staff.logout();
    });
  }
});
