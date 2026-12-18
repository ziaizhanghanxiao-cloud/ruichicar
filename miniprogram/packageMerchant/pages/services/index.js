const staff = require('../../../utils/staff');
const ui = require('../../../utils/ui');

function sessionLost(e) {
  return !!e && (e.status === 401 || e.code === 'UNAUTHORIZED');
}

function asArray(data) {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.items)) return data.items;
  return [];
}

function normalizeList(data) {
  return asArray(data).map(function (item) {
    return {
      id: item.id,
      name: item.name || '',
      slogan: item.slogan || '',
      intro: item.intro || '',
      image: item.image || null,
      sort: Number(item.sort) || 0,
      brandCount: asArray(item.brands).length,
      productCount: Number(item.productCount) || 0
    };
  });
}

Page({
  data: {
    loading: true,
    loadError: '',
    list: []
  },

  onShow() {
    if (!staff.guard()) return;
    this.load();
  },

  load() {
    if (this._loading) return Promise.resolve();
    this._loading = true;
    const self = this;
    if (!this.data.list.length) this.setData({ loading: true, loadError: '' });
    return staff
      .get('/api/admin/service-types', {}, { silent: true })
      .then(function (data) {
        self.setData({ list: normalizeList(data), loading: false, loadError: '' });
      })
      .catch(function (e) {
        self.setData({ loading: false });
        if (sessionLost(e)) {
          staff.logout();
          return;
        }
        if (self.data.list.length) ui.toast((e && e.message) || '刷新失败，请稍后重试');
        else self.setData({ loadError: (e && e.message) || '服务类型加载失败，请重试' });
      })
      .then(function () {
        self._loading = false;
      });
  },

  onAdd() {
    wx.navigateTo({ url: '/packageMerchant/pages/service-edit/index' });
  },

  onEdit(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: '/packageMerchant/pages/service-edit/index?id=' + id });
  },

  onDelete(e) {
    if (this._opLock) return;
    const id = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name || '该服务类型';
    const productCount = Number(e.currentTarget.dataset.products) || 0;
    const extra =
      productCount > 0
        ? '该服务下还有 ' + productCount + ' 款产品，需先删除产品才能删除服务类型。'
        : '该服务下的品牌关联会一并移除，且无法恢复。';
    const self = this;
    return ui
      .confirm({
        title: '删除服务类型',
        content: '确定删除「' + name + '」吗？' + extra,
        confirmText: '删除',
        confirmColor: '#B3372E'
      })
      .then(function (ok) {
        if (!ok) return null;
        self._opLock = true;
        return staff
          .del('/api/admin/service-types/' + id, {}, { silent: true })
          .then(function () {
            ui.toast('服务类型已删除', { icon: 'success' });
            return self.load();
          })
          .catch(function (err) {
            if (sessionLost(err)) {
              staff.logout();
              return;
            }
            // 409 等情况直接展示后端 message
            ui.toast((err && err.message) || '删除失败，请重试');
          })
          .then(function () {
            self._opLock = false;
          });
      });
  },

  noop() {}
});
