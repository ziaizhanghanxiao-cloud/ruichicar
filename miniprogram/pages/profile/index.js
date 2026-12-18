const api = require('../../utils/api');
const auth = require('../../utils/auth');
const media = require('../../utils/media');
const store = require('../../utils/store');
const ui = require('../../utils/ui');

function dateText(ms) {
  if (!ms) return '';
  const d = new Date(Number(ms));
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 把所有品牌下的车型拉平成“品牌 + 车型”的一个选择列表 */
function flattenModels(brands) {
  const result = [];
  (brands || []).forEach((brand) => {
    const brandName = brand.nameEn || brand.name || '';
    (brand.models || []).forEach((model) => {
      result.push({
        id: model.id,
        brandId: brand.id,
        brandName,
        name: model.name || '',
        label: brandName ? `${brandName} ${model.name}` : model.name
      });
    });
  });
  return result;
}

Page({
  data: {
    loading: true,
    loadError: '',
    saving: false,
    avatarUploading: false,
    user: null,
    nickname: '',
    avatarUrl: '',
    avatarMediaId: '',
    modelOptions: [],
    modelIndex: -1,
    modelName: '',
    storeName: '',
    originalStoreName: '',
    storeEditable: true,
    storeNextDate: '',
    inviteCode: ''
  },

  async onLoad() {
    await this.load();
  },

  async load() {
    this.setData({ loading: true, loadError: '' });
    if (!auth.isLoggedIn()) {
      this.setData({ loading: false, loadError: '请先在「我的」页面完成微信登录' });
      return;
    }
    try {
      let user = auth.current();
      user = await auth.refreshMe();
      const bootstrap = await store.getBootstrap(true);
      const modelOptions = flattenModels(bootstrap.vehicleBrands || []);
      let modelIndex = -1;
      if (user.vehicle && user.vehicle.modelId) {
        modelIndex = modelOptions.findIndex((item) => String(item.id) === String(user.vehicle.modelId));
      }
      const selected = modelIndex >= 0 ? modelOptions[modelIndex] : null;
      let avatarUrl = '';
      if (user.avatar && user.avatar.url) avatarUrl = await media.resolve(user.avatar.url).catch(() => '');
      const nextChangeAt = Number(user.storeNameNextChangeAt || 0);
      const storeEditable = !nextChangeAt || Date.now() >= nextChangeAt;
      this.setData({
        loading: false,
        loadError: '',
        user,
        nickname: user.nickname || '',
        avatarUrl,
        avatarMediaId: user.avatar ? user.avatar.id : '',
        modelOptions,
        modelIndex,
        modelName: selected ? selected.label : '',
        storeName: user.storeName || '',
        originalStoreName: user.storeName || '',
        storeEditable,
        storeNextDate: nextChangeAt && !storeEditable ? dateText(nextChangeAt) : '',
        inviteCode: user.inviteCode || ''
      });
    } catch (e) {
      this.setData({
        loading: false,
        loadError: (e && e.message) || '资料加载失败，请重试'
      });
    }
  },

  onRetry() {
    this.load();
  },

  onGoLogin() {
    wx.switchTab({ url: '/pages/mine/index' });
  },

  onNicknameInput(e) {
    this.setData({ nickname: e.detail.value });
  },

  onStoreInput(e) {
    if (!this.data.storeEditable) return;
    this.setData({ storeName: e.detail.value });
  },

  onModelChange(e) {
    const modelIndex = Number(e.detail.value);
    const model = this.data.modelOptions[modelIndex];
    if (!model) return;
    this.setData({ modelIndex, modelName: model.label });
  },

  onChooseAvatar(e) {
    if (this.data.avatarUploading) return;
    const url = e.detail && e.detail.avatarUrl;
    if (!url) return;
    const previousUrl = this.data.avatarUrl;
    const previousMediaId = this.data.avatarMediaId;
    this.setData({ avatarUrl: url, avatarUploading: true });
    api
      .uploadImage(url, { as: 'sales', silent: true })
      .then((mediaData) => this.setData({ avatarMediaId: mediaData.id, avatarUploading: false }))
      .catch((err) => {
        this.setData({ avatarUrl: previousUrl, avatarMediaId: previousMediaId, avatarUploading: false });
        ui.toast((err && err.message) || '头像上传失败，请重试');
      });
  },

  copyInvite() {
    if (!this.data.inviteCode) return;
    wx.setClipboardData({ data: this.data.inviteCode, success: () => ui.toast('邀请码已复制') });
  },

  async onSave() {
    if (this.data.saving) return;
    if (this.data.avatarUploading) {
      ui.toast('头像上传中，请稍候再保存');
      return;
    }
    const nickname = String(this.data.nickname || '').trim();
    if (!nickname) {
      ui.toast('请填写昵称');
      return;
    }
    const model = this.data.modelIndex >= 0 ? this.data.modelOptions[this.data.modelIndex] : null;
    const storeName = String(this.data.storeName || '').trim();
    if (!this.data.originalStoreName && !storeName) {
      ui.toast('请填写门店名称');
      return;
    }
    const storeChanged = storeName !== String(this.data.originalStoreName || '');
    if (storeChanged && !this.data.storeEditable) {
      ui.toast('门店名称30天内只能修改一次');
      return;
    }
    this.setData({ saving: true });
    try {
      await auth.updateProfile(
        {
          nickname,
          avatarMediaId: this.data.avatarMediaId || null,
          vehicleBrandId: model ? model.brandId : null,
          vehicleModelId: model ? model.id : null
        },
        { loading: '保存中' }
      );
      if (storeChanged) {
        const updated = await auth.updateStore(storeName);
        this.setData({
          user: updated,
          originalStoreName: updated.storeName || storeName,
          storeEditable: false,
          storeNextDate: dateText(updated.storeNameNextChangeAt)
        });
      }
      const user = auth.current();
      if (user && user.vehicle && user.vehicle.modelId) {
        store.setVehicle({
          brandId: user.vehicle.brandId,
          modelId: user.vehicle.modelId,
          brandName: user.vehicle.brandName,
          modelName: user.vehicle.modelName,
          description: user.vehicle.description || ''
        });
      }
      ui.toast('资料已保存', { icon: 'success' });
      setTimeout(() => wx.navigateBack(), 500);
    } catch (e) {
      if (e && (e.status === 401 || e.code === 'UNAUTHORIZED')) {
        this.setData({ loadError: '登录已过期，请重新登录' });
      } else {
        ui.toast((e && e.message) || '保存失败');
      }
    } finally {
      this.setData({ saving: false });
    }
  }
});
