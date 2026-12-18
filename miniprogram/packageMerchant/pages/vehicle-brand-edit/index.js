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

Page({
  data: {
    loading: false,
    loadError: '',
    saving: false,
    isEdit: false,
    brandId: '',
    pageTitle: '新增品牌',
    form: { name: '', nameEn: '', sort: '0' },
    errors: { name: '', nameEn: '', sort: '' }
  },

  onLoad(options) {
    const id = options && options.id ? options.id : '';
    this.setData({
      brandId: id,
      isEdit: !!id,
      pageTitle: id ? '编辑品牌' : '新增品牌',
      loading: !!id
    });
  },

  onShow() {
    if (!staff.guard()) return;
    if (this._loaded) return;
    if (this.data.isEdit) this.loadBrand(this.data.brandId);
    else {
      this._loaded = true;
      this.setData({ loading: false });
    }
  },

  onPageScroll(e) {
    this._scrollTop = e.scrollTop;
  },

  loadBrand(id) {
    if (this._loading) return;
    this._loading = true;
    const self = this;
    this.setData({ loading: true, loadError: '' });
    return staff
      .get('/api/admin/vehicle-brands', {}, { silent: true })
      .then(function (list) {
        const arr = asArray(list);
        let found = null;
        for (let i = 0; i < arr.length; i++) {
          if (String(arr[i].id) === String(id)) {
            found = arr[i];
            break;
          }
        }
        if (!found) {
          self.setData({ loading: false });
          ui.toast('品牌不存在或已被删除');
          setTimeout(function () {
            wx.navigateBack();
          }, 700);
          return;
        }
        self.setData({
          loading: false,
          form: {
            name: found.name || '',
            nameEn: found.nameEn || '',
            sort: String(Number(found.sort) || 0)
          }
        });
        self._loaded = true;
      })
      .catch(function (e) {
        self.setData({ loading: false });
        if (sessionLost(e)) {
          staff.logout();
          return;
        }
        self.setData({ loadError: (e && e.message) || '品牌加载失败，请重试' });
      })
      .then(function () {
        self._loading = false;
      });
  },

  retryLoad() {
    this.loadBrand(this.data.brandId);
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    const patch = { ['form.' + field]: e.detail.value };
    if (this.data.errors[field]) patch['errors.' + field] = '';
    this.setData(patch);
    this.markDirty();
  },

  markDirty() {
    this._dirty = true;
    if (!this._guardOn && typeof wx.enableAlertBeforeUnload === 'function') {
      this._guardOn = true;
      wx.enableAlertBeforeUnload({ message: '品牌信息尚未保存，确定要离开吗？' });
    }
  },

  clearUnloadGuard() {
    if (this._guardOn && typeof wx.disableAlertBeforeUnload === 'function') {
      wx.disableAlertBeforeUnload();
    }
    this._guardOn = false;
  },

  scrollToField(selector) {
    const self = this;
    wx.createSelectorQuery()
      .select(selector)
      .boundingClientRect(function (rect) {
        if (!rect) return;
        const top = (self._scrollTop || 0) + rect.top - 160;
        wx.pageScrollTo({ scrollTop: Math.max(0, top), duration: 240 });
      })
      .exec();
  },

  validate() {
    const name = String(this.data.form.name || '').trim();
    const nameEn = String(this.data.form.nameEn || '').trim();
    const sortRaw = String(this.data.form.sort === null || this.data.form.sort === undefined ? '' : this.data.form.sort).trim();
    const errors = { name: '', nameEn: '', sort: '' };
    let sort = 0;

    if (!name) errors.name = '请填写品牌名称';
    else if (name.length > 32) errors.name = '品牌名称最多 32 个字符';

    if (nameEn.length > 32) errors.nameEn = '英文名最多 32 个字符';

    if (sortRaw !== '') {
      if (!/^-?\d+$/.test(sortRaw)) errors.sort = '排序需填写整数';
      else sort = parseInt(sortRaw, 10);
    }

    this.setData({ errors: errors });

    const order = ['name', 'nameEn', 'sort'];
    for (let i = 0; i < order.length; i++) {
      if (errors[order[i]]) {
        ui.toast(errors[order[i]]);
        this.scrollToField('#field-' + order[i]);
        return null;
      }
    }
    return { name: name, nameEn: nameEn, sort: sort };
  },

  onSave() {
    if (this.data.saving) return;
    const payload = this.validate();
    if (!payload) return;
    const self = this;
    const isEdit = this.data.isEdit;
    this.setData({ saving: true });
    const task = isEdit
      ? staff.patch('/api/admin/vehicle-brands/' + this.data.brandId, payload, { silent: true })
      : staff.post('/api/admin/vehicle-brands', payload, { silent: true });
    return task
      .then(function () {
        ui.toast(isEdit ? '品牌已更新' : '品牌已创建', { icon: 'success' });
        self.clearUnloadGuard();
        setTimeout(function () {
          wx.navigateBack();
        }, 450);
      })
      .catch(function (e) {
        self.setData({ saving: false });
        if (sessionLost(e)) {
          staff.logout();
          return;
        }
        ui.toast((e && e.message) || '保存失败，请稍后重试');
      });
  }
});
