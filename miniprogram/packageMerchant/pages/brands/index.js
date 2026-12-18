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
      logo: item.logo || null,
      sort: Number(item.sort) || 0,
      productCount: Number(item.productCount) || 0
    };
  });
}

function emptySheetErrors() {
  return { name: '', logo: '' };
}

Page({
  data: {
    loading: true,
    loadError: '',
    list: [],
    sheetShow: false,
    sheetSaving: false,
    sheetEditingId: '',
    sheetName: '',
    sheetLogo: [],
    sheetErrors: emptySheetErrors()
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
      .get('/api/admin/product-brands', {}, { silent: true })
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
        else self.setData({ loadError: (e && e.message) || '品牌库加载失败，请重试' });
      })
      .then(function () {
        self._loading = false;
      });
  },

  onAdd() {
    this.setData({
      sheetShow: true,
      sheetSaving: false,
      sheetEditingId: '',
      sheetName: '',
      sheetLogo: [],
      sheetErrors: emptySheetErrors()
    });
  },

  onEdit(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    let item = null;
    for (let i = 0; i < this.data.list.length; i++) {
      if (String(this.data.list[i].id) === String(id)) {
        item = this.data.list[i];
        break;
      }
    }
    if (!item) return;
    this.setData({
      sheetShow: true,
      sheetSaving: false,
      sheetEditingId: item.id,
      sheetName: item.name,
      sheetLogo: item.logo ? [item.logo] : [],
      sheetErrors: emptySheetErrors()
    });
  },

  onSheetClose() {
    if (this.data.sheetSaving) return;
    this.setData({
      sheetShow: false,
      sheetEditingId: '',
      sheetName: '',
      sheetLogo: [],
      sheetErrors: emptySheetErrors()
    });
  },

  onNameInput(e) {
    const patch = { sheetName: e.detail.value };
    if (this.data.sheetErrors.name) patch['sheetErrors.name'] = '';
    this.setData(patch);
  },

  onLogoChange(e) {
    const value = (e.detail && e.detail.value) || [];
    const patch = { sheetLogo: value };
    if (value.length) patch['sheetErrors.logo'] = '';
    this.setData(patch);
  },

  onSave() {
    if (this.data.sheetSaving) return;
    const name = String(this.data.sheetName || '').trim();
    const logo = this.data.sheetLogo;
    const errors = emptySheetErrors();
    if (!name) errors.name = '请填写品牌名称';
    else if (name.length > 24) errors.name = '品牌名称最多 24 个字符';
    if (!logo.length || !logo[0] || !logo[0].id) errors.logo = '请上传品牌图标';
    this.setData({ sheetErrors: errors });
    if (errors.name) {
      ui.toast(errors.name);
      return;
    }
    if (errors.logo) {
      ui.toast(errors.logo);
      return;
    }

    const payload = { name: name, logoMediaId: logo[0].id };
    const editingId = this.data.sheetEditingId;
    const self = this;
    this.setData({ sheetSaving: true });
    const task = editingId
      ? staff.patch('/api/admin/product-brands/' + editingId, payload, { silent: true })
      : staff.post('/api/admin/product-brands', payload, { silent: true });
    return task
      .then(function () {
        self.setData({
          sheetSaving: false,
          sheetShow: false,
          sheetEditingId: '',
          sheetName: '',
          sheetLogo: [],
          sheetErrors: emptySheetErrors()
        });
        ui.toast(editingId ? '品牌已更新' : '品牌已创建', { icon: 'success' });
        return self.load();
      })
      .catch(function (e) {
        self.setData({ sheetSaving: false });
        if (sessionLost(e)) {
          staff.logout();
          return;
        }
        ui.toast((e && e.message) || '保存失败，请稍后重试');
      });
  },

  onDelete(e) {
    if (this._opLock) return;
    const id = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name || '该品牌';
    const self = this;
    return ui
      .confirm({
        title: '删除品牌',
        content: '确定删除品牌「' + name + '」吗？若该品牌已被服务或产品使用，需要先解除关联。',
        confirmText: '删除',
        confirmColor: '#B3372E'
      })
      .then(function (ok) {
        if (!ok) return null;
        self._opLock = true;
        return staff
          .del('/api/admin/product-brands/' + id, {}, { silent: true })
          .then(function () {
            ui.toast('品牌已删除', { icon: 'success' });
            return self.load();
          })
          .catch(function (err) {
            if (sessionLost(err)) {
              staff.logout();
              return;
            }
            // 409 等冲突直接展示后端 message
            ui.toast((err && err.message) || '删除失败，请重试');
          })
          .then(function () {
            self._opLock = false;
          });
      });
  },

  noop() {}
});
