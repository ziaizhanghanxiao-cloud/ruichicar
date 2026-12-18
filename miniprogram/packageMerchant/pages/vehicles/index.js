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

function normalizeModels(models) {
  return asArray(models).map(function (m) {
    return {
      id: m.id,
      name: m.name || '',
      description: m.description || '',
      image: m.image || null,
      sort: Number(m.sort) || 0
    };
  });
}

function normalizeBrands(list) {
  return asArray(list).map(function (b) {
    return {
      id: b.id,
      name: b.name || '',
      nameEn: b.nameEn || '',
      sort: Number(b.sort) || 0,
      models: normalizeModels(b.models)
    };
  });
}

Page({
  data: {
    loading: true,
    loadError: '',
    brands: [],
    expandedId: ''
  },

  onShow() {
    if (!staff.guard()) return;
    this.load();
  },

  load() {
    if (this._loading) return Promise.resolve();
    this._loading = true;
    const self = this;
    if (!this.data.brands.length) this.setData({ loading: true, loadError: '' });
    return staff
      .get('/api/admin/vehicle-brands', {}, { silent: true })
      .then(function (list) {
        const brands = normalizeBrands(list);
        const expandedId = brands.some(function (b) {
          return String(b.id) === String(self.data.expandedId);
        })
          ? self.data.expandedId
          : '';
        self.setData({ brands: brands, expandedId: expandedId, loading: false, loadError: '' });
      })
      .catch(function (e) {
        self.setData({ loading: false });
        if (sessionLost(e)) {
          staff.logout();
          return;
        }
        if (self.data.brands.length) ui.toast((e && e.message) || '刷新失败，请稍后重试');
        else self.setData({ loadError: (e && e.message) || '车型加载失败，请重试' });
      })
      .then(function () {
        self._loading = false;
      });
  },

  onToggleBrand(e) {
    const id = e.currentTarget.dataset.id;
    if (String(this.data.expandedId) === String(id)) {
      this.setData({ expandedId: '' });
    } else {
      this.setData({ expandedId: id });
    }
  },

  onAddBrand() {
    wx.navigateTo({ url: '/packageMerchant/pages/vehicle-brand-edit/index' });
  },

  onEditBrand(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: '/packageMerchant/pages/vehicle-brand-edit/index?id=' + id });
  },

  onDeleteBrand(e) {
    if (this._opLock) return;
    const id = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name || '该品牌';
    const self = this;
    return ui
      .confirm({
        title: '删除品牌',
        content: '删除「' + name + '」会同时删除其下全部车型，且无法恢复。确定删除吗？',
        confirmText: '删除',
        confirmColor: '#B3372E'
      })
      .then(function (ok) {
        if (!ok) return null;
        self._opLock = true;
        return staff
          .del('/api/admin/vehicle-brands/' + id, {}, { silent: true })
          .then(function () {
            if (String(self.data.expandedId) === String(id)) self.setData({ expandedId: '' });
            ui.toast('品牌已删除', { icon: 'success' });
            return self.load();
          })
          .catch(function (err) {
            if (sessionLost(err)) {
              staff.logout();
              return;
            }
            ui.toast((err && err.message) || '删除失败，请重试');
          })
          .then(function () {
            self._opLock = false;
          });
      });
  },

  onMoveBrandUp(e) {
    this.moveBrand(Number(e.currentTarget.dataset.index), -1);
  },

  onMoveBrandDown(e) {
    this.moveBrand(Number(e.currentTarget.dataset.index), 1);
  },

  moveBrand(index, dir) {
    if (this._opLock) return Promise.resolve();
    const list = this.data.brands;
    const target = index + dir;
    if (index < 0 || target < 0 || target >= list.length) return Promise.resolve();
    const next = list.slice();
    const tmp = next[index];
    next[index] = next[target];
    next[target] = tmp;
    const patches = [];
    next.forEach(function (item, i) {
      if (item.sort !== i * 10) patches.push({ id: item.id, sort: i * 10 });
    });
    if (!patches.length) {
      this.setData({ brands: next });
      return Promise.resolve();
    }
    const self = this;
    this._opLock = true;
    return Promise.all(
      patches.map(function (p) {
        return staff.patch('/api/admin/vehicle-brands/' + p.id, { sort: p.sort }, { silent: true });
      })
    )
      .then(function () {
        self.setData({
          brands: next.map(function (item, i) {
            return Object.assign({}, item, { sort: i * 10 });
          })
        });
      })
      .catch(function (e) {
        if (sessionLost(e)) {
          staff.logout();
          return;
        }
        ui.toast((e && e.message) || '排序失败，请重试');
        self.load();
      })
      .then(function () {
        self._opLock = false;
      });
  },

  onAddModel(e) {
    const brandId = e.currentTarget.dataset.id;
    if (!brandId) return;
    wx.navigateTo({ url: '/packageMerchant/pages/vehicle-model-edit/index?brandId=' + brandId });
  },

  onEditModel(e) {
    const id = e.currentTarget.dataset.id;
    const brandId = e.currentTarget.dataset.brand;
    if (!id || !brandId) return;
    wx.navigateTo({
      url: '/packageMerchant/pages/vehicle-model-edit/index?brandId=' + brandId + '&id=' + id
    });
  },

  onDeleteModel(e) {
    if (this._opLock) return;
    const id = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name || '该车型';
    const self = this;
    return ui
      .confirm({
        title: '删除车型',
        content: '确定删除车型「' + name + '」吗？删除后客户端将不再展示该车型。',
        confirmText: '删除',
        confirmColor: '#B3372E'
      })
      .then(function (ok) {
        if (!ok) return null;
        self._opLock = true;
        return staff
          .del('/api/admin/vehicle-models/' + id, {}, { silent: true })
          .then(function () {
            ui.toast('车型已删除', { icon: 'success' });
            return self.load();
          })
          .catch(function (err) {
            if (sessionLost(err)) {
              staff.logout();
              return;
            }
            ui.toast((err && err.message) || '删除失败，请重试');
          })
          .then(function () {
            self._opLock = false;
          });
      });
  },

  onMoveModelUp(e) {
    this.moveModel(e, -1);
  },

  onMoveModelDown(e) {
    this.moveModel(e, 1);
  },

  moveModel(e, dir) {
    if (this._opLock) return Promise.resolve();
    const brandId = e.currentTarget.dataset.brand;
    const index = Number(e.currentTarget.dataset.index);
    const brands = this.data.brands;
    let brandIndex = -1;
    for (let i = 0; i < brands.length; i++) {
      if (String(brands[i].id) === String(brandId)) {
        brandIndex = i;
        break;
      }
    }
    if (brandIndex < 0) return Promise.resolve();
    const models = brands[brandIndex].models || [];
    const target = index + dir;
    if (index < 0 || target < 0 || target >= models.length) return Promise.resolve();
    const next = models.slice();
    const tmp = next[index];
    next[index] = next[target];
    next[target] = tmp;
    const patches = [];
    next.forEach(function (item, i) {
      if (item.sort !== i * 10) patches.push({ id: item.id, sort: i * 10 });
    });
    const self = this;
    const key = 'brands[' + brandIndex + '].models';
    if (!patches.length) {
      this.setData({ [key]: next });
      return Promise.resolve();
    }
    this._opLock = true;
    return Promise.all(
      patches.map(function (p) {
        return staff.patch('/api/admin/vehicle-models/' + p.id, { sort: p.sort }, { silent: true });
      })
    )
      .then(function () {
        self.setData({
          [key]: next.map(function (item, i) {
            return Object.assign({}, item, { sort: i * 10 });
          })
        });
      })
      .catch(function (err) {
        if (sessionLost(err)) {
          staff.logout();
          return;
        }
        ui.toast((err && err.message) || '排序失败，请重试');
        self.load();
      })
      .then(function () {
        self._opLock = false;
      });
  },

  noop() {}
});
