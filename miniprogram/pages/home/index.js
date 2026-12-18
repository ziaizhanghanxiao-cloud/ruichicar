const api = require('../../utils/api');
const auth = require('../../utils/auth');
const media = require('../../utils/media');
const store = require('../../utils/store');
const ui = require('../../utils/ui');

function moneyText(cents) {
  const value = Number(cents || 0) / 100;
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function decorateBenefit(item) {
  const coupon = Object.assign({}, item);
  const type = coupon.discountType;
  let prefix = '';
  let main = '';
  let suffix = '';
  if (type === 'amount') {
    prefix = '¥';
    main = moneyText(coupon.discountValue);
    suffix = '立减';
  } else if (type === 'percent') {
    const value = Number(coupon.discountValue) / 10;
    main = (Number.isInteger(value) ? value : value.toFixed(1)) + '折';
  } else if (type === 'free') {
    main = '免费';
  } else {
    main = '专属优惠';
  }
  const products = (coupon.products || []).slice(0, 3);
  coupon.discountPrefix = prefix;
  coupon.discountMain = main;
  coupon.discountSuffix = suffix;
  coupon.previewProducts = products;
  coupon.moreCount = Math.max(0, Number(coupon.productCount || 0) - products.length);
  return coupon;
}

Page({
  data: {
    loading: true,
    loadError: '',
    statusBarHeight: 20,
    brands: [],
    activeBrandIndex: 0,
    activeBrandDisplay: '',
    models: [],
    activeModelIndex: 0,
    model: null,
    modelLine: '',
    heroFront: '',
    heroBack: '',
    frontOn: true,
    confirmed: false,
    store: null,
    brandHall: [],
    brandHallLoading: true,
    brandHallError: '',
    noticeShow: false,
    noticePages: [],
    noticeDismissing: false,
    benefits: [],
    benefitIndex: 0,
    benefitsLoading: true,
    benefitsError: '',
    benefitsNeedLogin: false
  },

  onLoad() {
    const app = getApp();
    this.setData({ statusBarHeight: (app.globalData && app.globalData.statusBarHeight) || 20 });
    this.load();
  },

  onShow() {
    const tabBar = this.getTabBar && this.getTabBar();
    if (tabBar) tabBar.setData({ selected: 0, hidden: false });
    // 从产品/服务页返回时同步车型确认态
    if (this.vehicleBrands) this.syncConfirmed();
    this.maybeShowNotice();
    this.loadBenefits();
  },

  onPullDownRefresh() {
    this.loadBenefits(true);
    this.loadBrandHall();
    this.load(true).then(() => wx.stopPullDownRefresh()).catch(() => wx.stopPullDownRefresh());
  },

  async load(force) {
    try {
      const data = await store.getBootstrap(force);
      this.bootstrap = data;
      this.vehicleBrands = data.vehicleBrands || [];
      this.setData({
        loading: false,
        loadError: '',
        store: data.store || null
      });
      this.selectInitialBrand();
      this.loadBrandHall();
    } catch (e) {
      this.setData({ loading: false, loadError: (e && e.message) || '内容加载失败，请下拉重试' });
    }
  },

  async loadBrandHall() {
    this.setData({ brandHallLoading: true, brandHallError: '' });
    try {
      let items = [];
      try {
        const data = await api.get('/api/brand-hall', {}, { silent: true });
        items = ((data && data.items) || []).map((item) => ({
          id: item.id,
          name: item.name || '',
          logo: item.logo || null,
          productCount: Number(item.productCount || 0),
          serviceCount: Number(item.serviceCount || 0),
          initial: (item.name || '品').slice(0, 1)
        }));
      } catch (hallError) {
        // 兼容尚未部署品牌馆接口的旧后端：用有产品的品牌列表降级展示。
        const brands = await api.get('/api/product-brands', {}, { silent: true });
        items = (brands || []).map((item) => ({
          id: item.id,
          name: item.name || '',
          logo: item.logo || null,
          productCount: Number(item.productCount || 0),
          serviceCount: 0,
          initial: (item.name || '品').slice(0, 1)
        }));
      }
      this.setData({ brandHallLoading: false, brandHall: items });
    } catch (e) {
      this.setData({
        brandHallLoading: false,
        brandHallError: (e && e.message) || '品牌加载失败'
      });
    }
  },

  onBrandHallRetry() {
    this.loadBrandHall();
  },

  selectInitialBrand() {
    const brands = this.vehicleBrands || [];
    if (!brands.length) return;
    const vehicle = store.getVehicle();
    let brandIndex = 0;
    if (vehicle) {
      const found = brands.findIndex((b) => String(b.id) === String(vehicle.brandId));
      if (found >= 0) brandIndex = found;
    }
    this.selectBrand(brandIndex, true);
  },

  onBrandTap(e) {
    const index = Number(e.currentTarget.dataset.index);
    if (index === this.data.activeBrandIndex) return;
    this.selectBrand(index, false);
  },

  selectBrand(index, initial) {    const brand = this.vehicleBrands[index];
    if (!brand) return;
    const models = brand.models || [];
    const vehicle = store.getVehicle();
    let modelIndex = 0;
    if (vehicle && String(vehicle.brandId) === String(brand.id)) {
      const found = models.findIndex((m) => String(m.id) === String(vehicle.modelId));
      if (found >= 0) modelIndex = found;
    }
    if (modelIndex >= models.length) modelIndex = 0;
    this.setData({
      brands: this.vehicleBrands.map((b, i) => ({
        id: b.id,
        name: b.name,
        nameEn: b.nameEn,
        active: i === index
      })),
      activeBrandIndex: index,
      activeBrandDisplay: (brand.nameEn || brand.name || '').toUpperCase(),
      models: models.map((m, i) => ({ id: m.id, name: m.name, active: i === modelIndex })),
      activeModelIndex: modelIndex
    });
    this.applyModel(modelIndex, !initial);
  },

  selectModel(e) {
    const index = Number(e.currentTarget.dataset.index);
    if (index === this.data.activeModelIndex) return;
    this.setData({
      activeModelIndex: index,
      models: this.data.models.map((m, i) => Object.assign({}, m, { active: i === index }))
    });
    this.applyModel(index, true);
  },

  applyModel(index, animate) {
    const brand = this.vehicleBrands[this.data.activeBrandIndex];
    const model = brand && brand.models ? brand.models[index] : null;
    if (!model) {
      this.setData({ model: null, modelLine: '' });
      return;
    }
    const url = model.image && model.image.url ? model.image.url : '';
    const line = `${(brand.nameEn || brand.name || '').toUpperCase()} ${model.name}`;
    const vehicle = store.getVehicle();
    const confirmed = !!(vehicle && String(vehicle.modelId) === String(model.id));
    this.setData({
      model: {
        id: model.id,
        name: model.name,
        description: model.description || '',
        image: model.image || null
      },
      modelLine: line,
      confirmed
    });
    // 图片固定在半屏位置，仅直接替换图片，不做位移/缩放动画
    const heroSeq = (this.heroSeq || 0) + 1;
    this.heroSeq = heroSeq;
    media.resolve(url).then((displayUrl) => {
      if (this.heroSeq !== heroSeq) return;
      this.setData({ heroFront: displayUrl, heroBack: '', frontOn: true });
    });
  },

  swapHero(url) {
    if (!url) return;
    if (!this.data.heroFront) {
      this.setData({ heroFront: url, frontOn: true });
      return;
    }
    if (this.data.heroFront === url && this.data.frontOn) return;
    if (this.heroTimer) clearTimeout(this.heroTimer);
    if (this.heroSwapTimer) clearTimeout(this.heroSwapTimer);
    this.setData({ heroBack: url });
    this.heroSwapTimer = setTimeout(() => {
      this.setData({ frontOn: false });
    }, 30);
    this.heroTimer = setTimeout(() => {
      this.setData({ heroFront: url, heroBack: '', frontOn: true });
      this.heroTimer = null;
    }, 380);
  },

  syncConfirmed() {
    const vehicle = store.getVehicle();
    const model = this.data.model;
    if (!vehicle || !model) {
      this.setData({ confirmed: false });
      return;
    }
    this.setData({ confirmed: String(vehicle.modelId) === String(model.id) });
  },

  onConfirmModel() {
    const model = this.data.model;
    const brand = this.vehicleBrands[this.data.activeBrandIndex];
    if (!model || !brand) return;
    if (this.data.confirmed) {
      ui.toast('该车型已确定');
      return;
    }
    const vehicle = {
      brandId: brand.id,
      modelId: model.id,
      brandName: brand.nameEn || brand.name,
      modelName: model.name,
      description: model.description || ''
    };
    this.setData({ confirmed: true });
    store.setVehicle(vehicle);
    if (auth.isLoggedIn()) {
      auth
        .updateProfile({
          vehicleBrandId: brand.id,
          vehicleModelId: model.id
        })
        .catch(() => {});
    }
    ui.toast('车型已确定', { icon: 'success' });
  },

  onGuide() {
    ui.openLocation(this.data.store);
  },

  async maybeShowNotice() {
    if (this.noticeChecking || this.data.noticeShow) return;
    const app = getApp();
    const user = app.globalData && app.globalData.user;
    const token = (app.globalData && app.globalData.token) || '';
    if (!user || !token) {
      this.noticeKey = '';
      return;
    }
    const key = `${user.id}:${token}`;
    if (this.noticeKey === key) return;
    this.noticeChecking = true;
    try {
      const data = await api.get('/api/sales/notice', {}, { silent: true });
      this.noticeKey = key;
      if (data && !data.dismissed && Array.isArray(data.pages) && data.pages.length) {
        this.setData({
          noticeShow: true,
          noticePages: data.pages,
          noticeDismissing: false
        });
      }
    } catch (e) {
      // 公告接口失败不阻塞首页，下次进入再试
    } finally {
      this.noticeChecking = false;
    }
  },

  onNoticeClose() {
    if (this.data.noticeDismissing) return;
    this.setData({ noticeShow: false, noticePages: [] });
  },

  async onNoticeDismiss() {
    if (this.data.noticeDismissing) return;
    this.setData({ noticeDismissing: true });
    try {
      await api.post('/api/sales/notice/dismiss', {}, { silent: true });
      this.setData({ noticeShow: false, noticePages: [], noticeDismissing: false });
      wx.showToast({ title: '已关闭提醒', icon: 'none' });
    } catch (e) {
      this.setData({ noticeDismissing: false });
      api.notify((e && e.message) || '操作失败，请重试');
    }
  },

  async loadBenefits(force) {
    const app = getApp();
    const token = (app.globalData && app.globalData.token) || '';
    if (!auth.isLoggedIn()) {
      this.benefitsKey = '';
      this.setData({
        benefits: [],
        benefitIndex: 0,
        benefitsLoading: false,
        benefitsError: '',
        benefitsNeedLogin: true
      });
      return;
    }
    if (!force && this.benefitsKey === token) return;
    this.benefitsKey = token;
    this.setData({ benefitsLoading: true, benefitsError: '', benefitsNeedLogin: false });
    try {
      const data = await api.get('/api/sales/benefits', {}, { silent: true });
      const items = ((data && data.items) || []).map(decorateBenefit);
      this.setData({
        benefits: items,
        benefitIndex: 0,
        benefitsLoading: false,
        benefitsError: '',
        benefitsNeedLogin: false
      });
    } catch (e) {
      this.setData({
        benefits: [],
        benefitsLoading: false,
        benefitsError: (e && e.message) || '优惠加载失败'
      });
    }
  },

  onBenefitChange(e) {
    this.setData({ benefitIndex: Number(e.detail.current) || 0 });
  },

  onBenefitLogin() {
    wx.switchTab({ url: '/pages/mine/index' });
  },

  onAllBenefitsTap() {
    if (!auth.isLoggedIn()) {
      this.onBenefitLogin();
      return;
    }
    wx.navigateTo({ url: '/pages/coupons/index' });
  },

  onBenefitRetry() {
    this.loadBenefits(true);
  },

  openBenefitProducts(coupon) {
    if (!coupon || !coupon.id) return;
    wx.navigateTo({
      url:
        '/pages/benefit-products/index?couponId=' +
        encodeURIComponent(coupon.id) +
        '&title=' +
        encodeURIComponent(coupon.name || '适用产品')
    });
  },

  onBenefitCardTap(e) {
    const index = Number(e.currentTarget.dataset.index);
    this.openBenefitProducts(this.data.benefits[index]);
  },

  onBenefitProductsTap(e) {
    const index = Number(e.currentTarget.dataset.index);
    this.openBenefitProducts(this.data.benefits[index]);
  },

  onBenefitProductTap(e) {
    const id = Number(e.currentTarget.dataset.productId);
    if (!id) return;
    wx.navigateTo({ url: '/pages/product-detail/index?id=' + id });
  },

  onBrandHallTap(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/brand-services/index?brandId=${id}` });
  },

  onShareAppMessage() {
    return {
      title: 'RICH Millet · 新能源汽车养护服务',
      path: '/pages/home/index'
    };
  }
});
