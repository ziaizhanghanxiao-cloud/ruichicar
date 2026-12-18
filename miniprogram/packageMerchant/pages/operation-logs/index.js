const staff = require('../../../utils/staff');

const ACTIONS = [
  { value: '', label: '全部操作' },
  { value: 'invite_verify', label: '邀请码核销' },
  { value: 'coupon_create', label: '创建卡券' },
  { value: 'coupon_update', label: '编辑卡券' },
  { value: 'coupon_merge', label: '合并卡券' },
  { value: 'coupon_migrate_legacy', label: '旧优惠迁移' },
  { value: 'sales_coupons_update', label: '调整销售卡券' },
  { value: 'sales_store_update', label: '销售修改门店' },
  { value: 'sales_delete', label: '销售注销账号' },
  { value: 'staff_create', label: '新增员工' },
  { value: 'staff_update', label: '编辑员工' },
  { value: 'staff_reset_password', label: '重置员工密码' },
  { value: 'staff_disable', label: '停用员工' },
  { value: 'content_change', label: '内容修改' }
];

const ACTION_LABELS = ACTIONS.reduce((map, item) => {
  if (item.value) map[item.value] = item.label;
  return map;
}, {});

const CONTENT_PATHS = {
  products: '产品内容',
  'service-types': '服务与品牌',
  'product-brands': '品牌库',
  'vehicle-brands': '车型品牌',
  'vehicle-models': '车型',
  store: '门店信息'
};

function parseTime(value) {
  if (!value) return '';
  const d = new Date(value);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function detailText(item) {
  const detail = item.detail || {};
  if (item.action === 'coupon_merge' && Array.isArray(detail.sourceNames)) {
    return detail.sourceNames.length ? '合并卡券：' + detail.sourceNames.join('、') : '';
  }
  if (item.action === 'invite_verify' && Array.isArray(detail.coupons)) {
    return detail.coupons.length ? '卡券：' + detail.coupons.join('、') : '未使用卡券';
  }
  if (item.action === 'content_change' && detail.path) {
    const path = String(detail.path).split('/').filter(Boolean)[0] || '';
    return CONTENT_PATHS[path] || detail.path;
  }
  if (item.action === 'coupon_migrate_legacy') return '将旧产品优惠迁移为卡券';
  if (item.action === 'staff_reset_password') return '重置员工登录密码';
  if (item.action === 'staff_disable') return '停用员工账号';
  return '';
}

Page({
  data: {
    loading: true,
    error: '',
    items: [],
    page: 1,
    hasMore: false,
    actions: ACTIONS,
    actionIndex: 0,
    action: '',
    inviteCode: '',
    filterOpen: false,
    filtered: false
  },

  onShow() {
    if (!staff.guard()) return;
    this.load(true);
  },

  async load(reset) {
    const page = reset ? 1 : this.data.page + 1;
    if (reset) this.setData({ loading: true, error: '' });
    try {
      const params = { page, pageSize: 30 };
      if (this.data.action) params.action = this.data.action;
      if (this.data.inviteCode) params.inviteCode = this.data.inviteCode;
      const data = await staff.get('/api/admin/operation-logs', params, { silent: true });
      const items = (data.items || []).map((item) =>
        Object.assign({}, item, {
          actionLabel: ACTION_LABELS[item.action] || item.action,
          timeText: parseTime(item.createdAt),
          detailText: detailText(item)
        })
      );
      const merged = reset ? items : this.data.items.concat(items);
      this.setData({
        loading: false,
        items: merged,
        page,
        hasMore: merged.length < Number(data.total || 0)
      });
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '操作记录加载失败' });
    }
  },

  onReachBottom() {
    if (this.data.hasMore) this.load(false);
  },

  onRetry() {
    this.load(true);
  },

  onFilterToggle() {
    this.setData({ filterOpen: !this.data.filterOpen });
  },

  onActionChange(e) {
    const index = Number(e.detail.value);
    const action = (this.data.actions[index] || {}).value || '';
    this.setData({ actionIndex: index, action, filtered: !!(action || this.data.inviteCode) });
  },

  onInviteInput(e) {
    const inviteCode = (e.detail.value || '').replace(/\D/g, '').slice(0, 8);
    this.setData({ inviteCode, filtered: !!(inviteCode || this.data.action) });
  },

  onFilterApply() {
    this.setData({ filterOpen: false });
    this.load(true);
  },

  onFilterReset() {
    this.setData({ actionIndex: 0, action: '', inviteCode: '', filtered: false, filterOpen: false });
    this.load(true);
  }
});
