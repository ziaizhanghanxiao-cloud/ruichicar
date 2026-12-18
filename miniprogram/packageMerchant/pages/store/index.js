const staff = require('../../../utils/staff');
const ui = require('../../../utils/ui');

function sessionLost(e) {
  return !!e && (e.status === 401 || e.code === 'UNAUTHORIZED');
}

function toCoordinate(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return isNaN(num) ? null : num;
}

function normalizeStore(data) {
  const s = data || {};
  return {
    name: s.name || '',
    welcome: s.welcome || '',
    openTime: s.openTime || '08:00',
    closeTime: s.closeTime || '18:30',
    openStatus: Number(s.openStatus) === 0 ? 0 : 1,
    addressName: s.addressName || '',
    addressDetail: s.addressDetail || '',
    latitude: toCoordinate(s.latitude),
    longitude: toCoordinate(s.longitude)
  };
}

Page({
  data: {
    loading: true,
    saving: false,
    loadError: '',
    form: normalizeStore(null),
    images: [],
    hasLocation: false,
    welcomeCount: 0,
    errors: {
      name: '',
      welcome: '',
      openTime: '',
      closeTime: '',
      addressName: '',
      addressDetail: ''
    }
  },

  onShow() {
    if (!staff.guard()) return;
    if (!this._loaded) {
      this._loaded = true;
      this.load();
    }
  },

  onPageScroll(e) {
    this._scrollTop = e.scrollTop;
  },

  load() {
    if (this._loading) return Promise.resolve();
    this._loading = true;
    const self = this;
    this.setData({ loading: true, loadError: '' });
    return staff
      .get('/api/admin/store', {}, { silent: true })
      .then(function (data) {
        const form = normalizeStore(data);
        self.setData({
          loading: false,
          loadError: '',
          form: form,
          images: data && data.icon ? [data.icon] : [],
          hasLocation: form.latitude !== null && form.longitude !== null,
          welcomeCount: form.welcome.length
        });
      })
      .catch(function (e) {
        self.setData({ loading: false });
        if (sessionLost(e)) {
          staff.logout();
          return;
        }
        self.setData({ loadError: (e && e.message) || '门店信息加载失败，请重试' });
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
    if (field === 'welcome') patch.welcomeCount = String(value || '').length;
    if (field === 'addressName' || field === 'addressDetail') {
      // 地址文本一旦变化，旧坐标不再可信，必须重新通过地图选点
      patch['form.latitude'] = null;
      patch['form.longitude'] = null;
      patch.hasLocation = false;
    }
    this.setData(patch);
    this.markDirty();
  },

  onImageChange(e) {
    this.setData({ images: (e.detail && e.detail.value) || [] });
    this.markDirty();
  },

  onOpenTimeChange(e) {
    this.setData({ 'form.openTime': e.detail.value, 'errors.openTime': '' });
    this.markDirty();
  },

  onCloseTimeChange(e) {
    this.setData({ 'form.closeTime': e.detail.value, 'errors.closeTime': '' });
    this.markDirty();
  },

  onStatusChange(e) {
    const checked = !!(e.detail && e.detail.value);
    this.setData({ 'form.openStatus': checked ? 1 : 0 });
    this.markDirty();
  },

  onChooseLocation() {
    const self = this;
    wx.chooseLocation({
      success(res) {
        if (!res || !res.name) {
          ui.toast('未选择有效门店位置');
          return;
        }
        const patch = {
          'form.addressName': res.name,
          'form.latitude': typeof res.latitude === 'number' ? res.latitude : Number(res.latitude),
          'form.longitude': typeof res.longitude === 'number' ? res.longitude : Number(res.longitude),
          hasLocation: true,
          'errors.addressName': '',
          'errors.addressDetail': ''
        };
        if (res.address) patch['form.addressDetail'] = res.address;
        self.setData(patch);
        self.markDirty();
      },
      fail(err) {
        const msg = (err && err.errMsg) || '';
        if (msg.indexOf('cancel') >= 0) return;
        ui.toast('打开地图失败，请检查定位权限后重试');
      }
    });
  },

  markDirty() {
    this._dirty = true;
    if (!this._guardOn && typeof wx.enableAlertBeforeUnload === 'function') {
      this._guardOn = true;
      wx.enableAlertBeforeUnload({ message: '门店信息尚未保存，确定要离开吗？' });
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
    const welcome = String(form.welcome || '').trim();
    const addressName = String(form.addressName || '').trim();
    const addressDetail = String(form.addressDetail || '').trim();
    const errors = {
      name: '',
      welcome: '',
      openTime: '',
      closeTime: '',
      addressName: '',
      addressDetail: ''
    };

    if (!name) errors.name = '请填写门店名称';
    else if (name.length > 32) errors.name = '门店名称最多 32 个字符';

    if (!welcome) errors.welcome = '请填写欢迎语';
    else if (welcome.length > 80) errors.welcome = '欢迎语最多 80 个字符';

    if (!/^\d{2}:\d{2}$/.test(form.openTime || '')) errors.openTime = '请选择营业开始时间';
    if (!/^\d{2}:\d{2}$/.test(form.closeTime || '')) errors.closeTime = '请选择营业结束时间';
    if (!errors.openTime && !errors.closeTime && form.openTime >= form.closeTime) {
      errors.closeTime = '结束时间必须晚于开始时间';
    }

    if (addressName.length > 64) errors.addressName = '地址名称最多 64 个字符';
    if (addressDetail.length > 160) errors.addressDetail = '详细地址最多 160 个字符';
    const lat = toCoordinate(form.latitude);
    const lng = toCoordinate(form.longitude);
    if ((addressName || addressDetail) && (lat === null || lng === null)) {
      errors.addressName = '请通过地图选择门店位置';
    }
    if ((lat !== null || lng !== null) && !addressName) {
      errors.addressName = '请填写门店地址名称';
    }

    this.setData({ errors: errors });

    const order = ['name', 'welcome', 'openTime', 'closeTime', 'addressName', 'addressDetail'];
    const targets = {
      name: '#field-name',
      welcome: '#field-welcome',
      openTime: '#field-time',
      closeTime: '#field-time',
      addressName: '#field-address',
      addressDetail: '#field-address'
    };
    for (let i = 0; i < order.length; i++) {
      const key = order[i];
      if (errors[key]) {
        ui.toast(errors[key]);
        this.scrollToField(targets[key]);
        return null;
      }
    }
    return { name, welcome, addressName, addressDetail };
  },

  onSave() {
    if (this.data.saving) return;
    const basic = this.validate();
    if (!basic) return;
    const form = this.data.form;
    const images = this.data.images;
    const latitude = toCoordinate(form.latitude);
    const longitude = toCoordinate(form.longitude);
    const paired = latitude !== null && longitude !== null;
    const payload = {
      name: basic.name,
      welcome: basic.welcome,
      iconMediaId: images.length && images[0] && images[0].id ? images[0].id : null,
      openTime: form.openTime,
      closeTime: form.closeTime,
      openStatus: Number(form.openStatus) === 1 ? 1 : 0,
      addressName: basic.addressName,
      addressDetail: basic.addressDetail,
      latitude: paired ? latitude : null,
      longitude: paired ? longitude : null
    };
    const self = this;
    this.setData({ saving: true });
    return staff
      .patch('/api/admin/store', payload, { silent: true })
      .then(function (data) {
        if (data) {
          const nextForm = normalizeStore(data);
          self.setData({
            form: nextForm,
            images: data.icon ? [data.icon] : [],
            hasLocation: nextForm.latitude !== null && nextForm.longitude !== null,
            welcomeCount: nextForm.welcome.length,
            saving: false
          });
        } else {
          self.setData({ saving: false });
        }
        ui.toast('门店信息已保存', { icon: 'success' });
        self.clearUnloadGuard();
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
