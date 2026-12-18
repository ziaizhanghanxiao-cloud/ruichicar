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
    loading: true,
    loadError: '',
    saving: false,
    isEdit: false,
    modelId: '',
    brandId: '',
    brandName: '',
    pageTitle: '新增车型',
    form: { name: '', description: '', sort: '0' },
    descriptionCount: 0,
    images: [],
    errors: { name: '', description: '', image: '', sort: '' }
  },

  onLoad(options) {
    const brandId = options && options.brandId ? options.brandId : '';
    const id = options && options.id ? options.id : '';
    if (!brandId && !id) {
      ui.toast('缺少品牌信息，请返回重试');
      setTimeout(function () {
        wx.navigateBack();
      }, 700);
      this.setData({ loading: false });
      return;
    }
    this.setData({
      brandId: brandId,
      modelId: id,
      isEdit: !!id,
      pageTitle: id ? '编辑车型' : '新增车型'
    });
  },

  onShow() {
    if (!staff.guard()) return;
    if (this._loaded) return;
    if (!this.data.brandId && !this.data.modelId) return;
    this.load(this.data.brandId, this.data.modelId);
  },

  retryLoad() {
    this.load(this.data.brandId, this.data.modelId);
  },

  onPageScroll(e) {
    this._scrollTop = e.scrollTop;
  },

  load(brandId, modelId) {
    if (this._loading) return;
    this._loading = true;
    const self = this;
    this.setData({ loading: true, loadError: '' });
    return staff
      .get('/api/admin/vehicle-brands', {}, { silent: true })
      .then(function (list) {
        const arr = asArray(list);
        let brand = null;
        for (let i = 0; i < arr.length; i++) {
          if (String(arr[i].id) === String(brandId)) {
            brand = arr[i];
            break;
          }
        }
        let model = null;
        if (!brand) {
          for (let i = 0; i < arr.length; i++) {
            const models = asArray(arr[i].models);
            for (let j = 0; j < models.length; j++) {
              if (String(models[j].id) === String(modelId)) {
                brand = arr[i];
                model = models[j];
                break;
              }
            }
            if (model) break;
          }
        } else if (modelId) {
          const models = asArray(brand.models);
          for (let i = 0; i < models.length; i++) {
            if (String(models[i].id) === String(modelId)) {
              model = models[i];
              break;
            }
          }
        }

        if (!brand) {
          self.setData({ loading: false });
          ui.toast('品牌不存在或已被删除');
          setTimeout(function () {
            wx.navigateBack();
          }, 700);
          return;
        }
        if (modelId && !model) {
          self.setData({ loading: false });
          ui.toast('车型不存在或已被删除');
          setTimeout(function () {
            wx.navigateBack();
          }, 700);
          return;
        }

        const description = model ? model.description || '' : '';
        self.setData({
          loading: false,
          brandId: brand.id,
          brandName: brand.nameEn || brand.name || '',
          form: {
            name: model ? model.name || '' : '',
            description: description,
            sort: String(model ? Number(model.sort) || 0 : 0)
          },
          descriptionCount: description.length,
          images: model && model.image ? [model.image] : []
        });
        self._loaded = true;
      })
      .catch(function (e) {
        self.setData({ loading: false });
        if (sessionLost(e)) {
          staff.logout();
          return;
        }
        self.setData({ loadError: (e && e.message) || '车型加载失败，请重试' });
      })
      .then(function () {
        self._loading = false;
      });
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    const value = e.detail.value;
    const patch = { ['form.' + field]: value };
    if (this.data.errors[field]) patch['errors.' + field] = '';
    if (field === 'description') patch.descriptionCount = String(value || '').length;
    this.setData(patch);
    this.markDirty();
  },

  onImageChange(e) {
    const value = (e.detail && e.detail.value) || [];
    const patch = { images: value };
    if (value.length) patch['errors.image'] = '';
    this.setData(patch);
    this.markDirty();
  },

  markDirty() {
    this._dirty = true;
    if (!this._guardOn && typeof wx.enableAlertBeforeUnload === 'function') {
      this._guardOn = true;
      wx.enableAlertBeforeUnload({ message: '车型信息尚未保存，确定要离开吗？' });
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
    const description = String(this.data.form.description || '').trim();
    const sortRaw = String(this.data.form.sort === null || this.data.form.sort === undefined ? '' : this.data.form.sort).trim();
    const errors = { name: '', description: '', image: '', sort: '' };
    let sort = 0;

    if (!name) errors.name = '请填写车型名称';
    else if (name.length > 64) errors.name = '车型名称最多 64 个字符';

    if (description.length > 80) errors.description = '描述最多 80 个字符';

    if (!this.data.images.length || !this.data.images[0] || !this.data.images[0].id) {
      errors.image = '请上传车型图片';
    }

    if (sortRaw !== '') {
      if (!/^-?\d+$/.test(sortRaw)) errors.sort = '排序需填写整数';
      else sort = parseInt(sortRaw, 10);
    }

    this.setData({ errors: errors });

    const order = ['name', 'description', 'image', 'sort'];
    for (let i = 0; i < order.length; i++) {
      if (errors[order[i]]) {
        ui.toast(errors[order[i]]);
        this.scrollToField('#field-' + order[i]);
        return null;
      }
    }
    return {
      name: name,
      description: description,
      imageMediaId: this.data.images[0].id,
      sort: sort
    };
  },

  onSave() {
    if (this.data.saving) return;
    const payload = this.validate();
    if (!payload) return;
    const self = this;
    const isEdit = this.data.isEdit;
    let task;
    this.setData({ saving: true });
    if (isEdit) {
      task = staff.patch('/api/admin/vehicle-models/' + this.data.modelId, payload, { silent: true });
    } else {
      const body = Object.assign({ brandId: Number(this.data.brandId) || this.data.brandId }, payload);
      task = staff.post('/api/admin/vehicle-models', body, { silent: true });
    }
    return task
      .then(function () {
        ui.toast(isEdit ? '车型已更新' : '车型已创建', { icon: 'success' });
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
