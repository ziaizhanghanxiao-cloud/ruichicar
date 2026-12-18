const staff = require('../../../utils/staff');
const api = require('../../../utils/api');
const ui = require('../../../utils/ui');

function sessionLost(e) {
  return !!e && (e.status === 401 || e.code === 'UNAUTHORIZED');
}

function asArray(data) {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.items)) return data.items;
  return [];
}

/** 去掉全部空白字符（与服务端「8 字标语」校验一致） */
function stripWhitespace(text) {
  return String(text || '').replace(/\s/g, '');
}

function emptyErrors() {
  return { name: '', slogan: '', intro: '', image: '', sort: '', brands: '' };
}

Page({
  data: {
    loading: true,
    saving: false,
    loadError: '',
    isEdit: false,
    serviceId: '',
    pageTitle: '新增服务',
    form: { name: '', slogan: '', intro: '', sort: '0' },
    sloganCount: 0,
    introCount: 0,
    images: [],
    brandRows: [],
    errors: emptyErrors(),
    sheetShow: false,
    sheetList: [],
    sheetCount: 0
  },

  onLoad(options) {
    const id = options && options.id ? options.id : '';
    this.setData({
      serviceId: id,
      isEdit: !!id,
      pageTitle: id ? '编辑服务' : '新增服务'
    });
  },

  onShow() {
    if (!staff.guard()) return;
    if (this._loaded) {
      this.refreshBrandLibrary();
      return;
    }
    this.loadAll();
  },

  onPageScroll(e) {
    this._scrollTop = e.scrollTop;
  },

  loadAll() {
    if (this._loading) return Promise.resolve();
    this._loading = true;
    const self = this;
    return Promise.all([
      staff.get('/api/admin/service-types', {}, { silent: true }),
      staff.get('/api/admin/product-brands', {}, { silent: true })
    ])
      .then(function (res) {
        const types = asArray(res[0]);
        self.allBrands = asArray(res[1]);
        const id = self.data.serviceId;
        if (!id) {
          self.setData({ loading: false, loadError: '' });
          self._loaded = true;
          return;
        }
        let found = null;
        for (let i = 0; i < types.length; i++) {
          if (String(types[i].id) === String(id)) {
            found = types[i];
            break;
          }
        }
        if (!found) {
          self.setData({ loading: false });
          ui.toast('服务类型不存在或已被删除');
          setTimeout(function () {
            wx.navigateBack();
          }, 700);
          return;
        }
        const slogan = found.slogan || '';
        const intro = found.intro || '';
        const rows = asArray(found.brands).map(function (b) {
          return {
            brandId: b.id,
            name: b.name || '',
            logo: b.logo || null,
            recommend: b.recommend || ''
          };
        });
        self.setData({
          loading: false,
          loadError: '',
          form: {
            name: found.name || '',
            slogan: slogan,
            intro: intro,
            sort: String(Number(found.sort) || 0)
          },
          sloganCount: stripWhitespace(slogan).length,
          introCount: intro.length,
          images: found.image ? [found.image] : [],
          brandRows: rows
        });
        self._loaded = true;
      })
      .catch(function (e) {
        self.setData({ loading: false });
        if (sessionLost(e)) {
          staff.logout();
          return;
        }
        self.setData({ loadError: (e && e.message) || '服务加载失败，请重试' });
      })
      .then(function () {
        self._loading = false;
      });
  },

  refreshBrandLibrary() {
    const self = this;
    staff
      .get('/api/admin/product-brands', {}, { silent: true })
      .then(function (data) {
        self.allBrands = asArray(data);
      })
      .catch(function (e) {
        if (sessionLost(e)) staff.logout();
      });
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    const value = e.detail.value;
    const patch = { ['form.' + field]: value };
    if (this.data.errors[field]) patch['errors.' + field] = '';
    if (field === 'slogan') patch.sloganCount = stripWhitespace(value).length;
    if (field === 'intro') patch.introCount = String(value || '').length;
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

  onRecommendInput(e) {
    const index = Number(e.currentTarget.dataset.index);
    if (!this.data.brandRows[index]) return;
    const patch = { ['brandRows[' + index + '].recommend']: e.detail.value };
    if (this.data.errors.brands) patch['errors.brands'] = '';
    this.setData(patch);
    this.markDirty();
  },

  onMoveBrand(e) {
    const index = Number(e.currentTarget.dataset.index);
    const dir = Number(e.currentTarget.dataset.dir);
    const rows = this.data.brandRows.slice();
    const target = index + dir;
    if (target < 0 || target >= rows.length) return;
    const tmp = rows[index];
    rows[index] = rows[target];
    rows[target] = tmp;
    this.setData({ brandRows: rows });
    this.markDirty();
  },

  onRemoveBrand(e) {
    const index = Number(e.currentTarget.dataset.index);
    const rows = this.data.brandRows.slice();
    if (!rows[index]) return;
    rows.splice(index, 1);
    this.setData({ brandRows: rows, 'errors.brands': '' });
    this.markDirty();
  },

  onOpenBrandSheet() {
    const exists = {};
    this.data.brandRows.forEach(function (row) {
      exists[String(row.brandId)] = true;
    });
    const list = (this.allBrands || [])
      .filter(function (b) {
        return !exists[String(b.id)];
      })
      .map(function (b) {
        return {
          id: b.id,
          name: b.name || '',
          logo: b.logo || null,
          productCount: Number(b.productCount) || 0,
          picked: false
        };
      });
    this.setData({ sheetShow: true, sheetList: list, sheetCount: 0 });
  },

  onSheetClose() {
    this.setData({ sheetShow: false, sheetList: [], sheetCount: 0 });
  },

  onToggleSheetBrand(e) {
    const id = e.currentTarget.dataset.id;
    const list = this.data.sheetList.map(function (item) {
      if (String(item.id) !== String(id)) return item;
      return Object.assign({}, item, { picked: !item.picked });
    });
    const count = list.filter(function (item) {
      return item.picked;
    }).length;
    this.setData({ sheetList: list, sheetCount: count });
  },

  onConfirmSheet() {
    const picked = this.data.sheetList.filter(function (item) {
      return item.picked;
    });
    if (!picked.length) {
      ui.toast('请先选择要添加的品牌');
      return;
    }
    const rows = this.data.brandRows.concat(
      picked.map(function (b) {
        return { brandId: b.id, name: b.name, logo: b.logo, recommend: '' };
      })
    );
    this.setData({ brandRows: rows, sheetShow: false, sheetList: [], sheetCount: 0 });
    this.markDirty();
  },

  onGoBrands() {
    this.setData({ sheetShow: false, sheetList: [], sheetCount: 0 });
    wx.navigateTo({ url: '/packageMerchant/pages/brands/index' });
  },

  markDirty() {
    this._dirty = true;
    if (!this._guardOn && typeof wx.enableAlertBeforeUnload === 'function') {
      this._guardOn = true;
      wx.enableAlertBeforeUnload({ message: '服务信息尚未保存，确定要离开吗？' });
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
    const form = this.data.form;
    const name = String(form.name || '').trim();
    const slogan = String(form.slogan || '').trim();
    const sloganBody = stripWhitespace(slogan);
    const intro = String(form.intro || '').trim();
    const sortRaw = String(form.sort === null || form.sort === undefined ? '' : form.sort).trim();
    const errors = emptyErrors();
    let sort = 0;

    if (!name) errors.name = '请填写服务名称';
    else if (name.length > 16) errors.name = '服务名称最多 16 个字符';

    if (!sloganBody) errors.slogan = '请填写 8 字标语';
    else if (sloganBody.length !== 8) {
      errors.slogan = '标语去掉空格后必须恰好 8 个字（当前 ' + sloganBody.length + ' 个）';
    }

    if (!intro) errors.intro = '请填写介绍语';
    else if (intro.length > 80) errors.intro = '介绍语最多 80 个字符';

    const images = this.data.images;
    if (!images.length || !images[0] || !images[0].id) errors.image = '请上传服务配图';

    if (sortRaw !== '') {
      if (!/^-?\d+$/.test(sortRaw)) errors.sort = '排序需填写整数';
      else sort = parseInt(sortRaw, 10);
    }

    const rows = this.data.brandRows;
    for (let i = 0; i < rows.length; i++) {
      const recommend = String(rows[i].recommend || '').trim();
      if (!recommend) {
        errors.brands = '请填写「' + rows[i].name + '」的推荐语';
        break;
      }
      if (recommend.length > 120) {
        errors.brands = '「' + rows[i].name + '」的推荐语最多 120 个字';
        break;
      }
    }

    this.setData({ errors: errors });

    const order = ['name', 'slogan', 'intro', 'image', 'sort', 'brands'];
    const targets = {
      name: '#field-name',
      slogan: '#field-slogan',
      intro: '#field-intro',
      image: '#field-image',
      sort: '#field-sort',
      brands: '#field-brands'
    };
    for (let i = 0; i < order.length; i++) {
      const key = order[i];
      if (errors[key]) {
        ui.toast(errors[key]);
        this.scrollToField(targets[key]);
        return null;
      }
    }

    return {
      name: name,
      slogan: slogan,
      intro: intro,
      imageMediaId: images[0].id,
      sort: sort
    };
  },

  onSave() {
    if (this.data.saving) return;
    const basic = this.validate();
    if (!basic) return;

    const self = this;
    const rows = this.data.brandRows.map(function (row, index) {
      return {
        brandId: row.brandId,
        recommend: String(row.recommend || '').trim(),
        sort: index * 10
      };
    });
    const payload = {
      name: basic.name,
      slogan: basic.slogan,
      intro: basic.intro,
      imageMediaId: basic.imageMediaId,
      sort: basic.sort
    };

    let serviceId = this.data.serviceId;
    this.setData({ saving: true });

    const saveType = serviceId
      ? staff.patch('/api/admin/service-types/' + serviceId, payload, { silent: true })
      : staff.post('/api/admin/service-types', payload, { silent: true });

    return saveType
      .then(function (saved) {
        if (!serviceId) {
          serviceId = saved && saved.id ? saved.id : '';
          if (!serviceId) throw new Error('保存成功但未获取到服务 ID，请返回列表后重试');
          self.setData({ serviceId: serviceId, isEdit: true, pageTitle: '编辑服务' });
        }
        // 全量替换服务类型下的品牌关系（staff.js 未封装 PUT，走统一请求层并指定员工 token）
        return api.request('/api/admin/service-types/' + serviceId + '/brands', {
          method: 'PUT',
          data: { brands: rows },
          as: 'staff',
          silent: true
        });
      })
      .then(function () {
        ui.toast('服务已保存', { icon: 'success' });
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
