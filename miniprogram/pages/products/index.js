const api = require('../../utils/api');
const auth = require('../../utils/auth');
const store = require('../../utils/store');

const PAGE_SIZE = 20;

Page({
  data: {
    loading: true,
    loadingMore: false,
    error: '',
    empty: false,
    brands: [],
    brandId: 0,
    brandTabs: [{ id: 0, name: '所有' }],
    products: [],
    page: 1,
    total: 0,
    hasMore: false,
    vehicleModelId: 0,
    loggedIn: false
  },

  onLoad() {
    const vehicle = store.getVehicle();
    const vehicleModelId = vehicle && vehicle.modelId ? Number(vehicle.modelId) : 0;
    this.vehicleModelId = vehicleModelId;
    this.setData({ vehicleModelId });
    this.initialized = true;
    this.loadAll();
  },

  onShow() {
    const tabBar = this.getTabBar && this.getTabBar();
    if (tabBar) tabBar.setData({ selected: 1, hidden: false });
    this.setData({ loggedIn: auth.isLoggedIn() });
    const vehicle = store.getVehicle();
    const modelId = vehicle && vehicle.modelId ? Number(vehicle.modelId) : 0;
    if (modelId !== this.data.vehicleModelId) {
      this.vehicleModelId = modelId;
      this.setData({ vehicleModelId: modelId, brandId: 0 });
      this.loadAll();
    }
  },

  async loadAll() {
    this.setData({ loading: true, error: '', empty: false });
    try {
      const params = {};
      if (this.data.vehicleModelId) params.vehicleModelId = this.data.vehicleModelId;
      const [brands] = await Promise.all([
        api.get('/api/product-brands', params, { silent: true })
      ]);
      const brandTabs = [{ id: 0, name: '所有' }].concat(
        (brands || []).map((item) => ({ id: Number(item.id), name: item.name }))
      );
      this.setData({ brands: brands || [], brandTabs });
      await this.loadProducts(true);
    } catch (e) {
      this.setData({
        loading: false,
        error: (e && e.message) || '产品加载失败，请稍后重试',
        products: [],
        empty: false
      });
    }
  },

  async loadProducts(reset) {
    if (this.loadingProducts) return;
    this.loadingProducts = true;
    const page = reset ? 1 : this.data.page + 1;
    if (reset) this.setData({ loading: true, error: '', empty: false });
    else this.setData({ loadingMore: true });
    try {
      const params = { page, pageSize: PAGE_SIZE };
      if (this.data.brandId) params.brandId = this.data.brandId;
      if (this.data.vehicleModelId) params.vehicleModelId = this.data.vehicleModelId;
      const data = await api.get('/api/products', params, { silent: true });
      const items = ((data && data.items) || []).map((item) => ({
        id: item.id,
        name: item.name || '',
        recommend: item.recommend || '',
        price: item.price,
        priceNote: item.priceNote || '',
        coverUrl: item.cover && item.cover.url ? item.cover.url : '',
        brandName: item.brandName || '',
        serviceTypeName: item.serviceTypeName || ''
      })).sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
      const total = Number((data && data.total) || 0);
      const merged = reset ? items : this.data.products.concat(items);
      this.setData({
        loading: false,
        loadingMore: false,
        products: merged,
        total,
        page,
        hasMore: merged.length < total,
        empty: merged.length === 0
      });
    } catch (e) {
      this.setData({
        loading: false,
        loadingMore: false,
        error: (e && e.message) || '产品加载失败，请稍后重试'
      });
    } finally {
      this.loadingProducts = false;
    }
  },

  onBrandTap(e) {
    const brandId = Number(e.currentTarget.dataset.id) || 0;
    if (brandId === this.data.brandId) return;
    this.setData({ brandId, products: [], page: 1, total: 0, hasMore: false });
    wx.pageScrollTo({ scrollTop: 0, duration: 200 });
    this.loadProducts(true);
  },

  onSearch() {
    wx.navigateTo({ url: '/pages/search/index' });
  },

  onShowAll() {
    if (this.data.brandId === 0) return;
    this.setData({ brandId: 0, products: [], page: 1, total: 0, hasMore: false });
    this.loadProducts(true);
  },

  onProductTap(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!id) return;
    wx.navigateTo({ url: '/pages/product-detail/index?id=' + id });
  },

  onRetry() {
    this.loadAll();
  },

  onReachBottom() {
    if (this.data.hasMore && !this.loadingProducts) this.loadProducts(false);
  },

  onPullDownRefresh() {
    this.loadAll().then(() => wx.stopPullDownRefresh()).catch(() => wx.stopPullDownRefresh());
  },

  onHome() {
    wx.switchTab({ url: '/pages/home/index' });
  }
});
