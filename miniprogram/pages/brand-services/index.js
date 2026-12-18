const api = require('../../utils/api');

Page({
  data: {
    loading: true,
    error: '',
    brandId: 0,
    brand: null,
    items: [],
    selectedId: 0,
    selected: null
  },

  onLoad(options) {
    const brandId = Number(options && options.brandId) || 0;
    this.setData({ brandId });
    if (!brandId) {
      this.setData({ loading: false, error: '缺少品牌信息，请返回重试' });
      return;
    }
    this.load();
  },

  async load() {
    if (this.requesting) return;
    this.requesting = true;
    this.setData({ loading: true, error: '' });
    try {
      let brand = null;
      let items = [];
      try {
        const data = await api.get(`/api/brands/${this.data.brandId}/services`, {}, { silent: true });
        brand = data.brand || null;
        items = data.items || [];
      } catch (brandError) {
        // 兼容尚未部署品牌服务接口的旧后端：从服务类型关系里反查该品牌。
        const brands = await api.get('/api/product-brands', {}, { silent: true });
        brand = (brands || []).find((item) => Number(item.id) === this.data.brandId) || null;
        const types = await api.get('/api/service-types', {}, { silent: true });
        items = (types || [])
          .map((type) => {
            const relation = (type.brands || []).find((item) => Number(item.id) === this.data.brandId);
            if (!relation) return null;
            return Object.assign({}, type, {
              recommend: relation.recommend || '',
              productCount: 0
            });
          })
          .filter(Boolean);
      }
      if (!brand) throw new Error('品牌不存在');
      this.setData({
        loading: false,
        brand,
        brandInitial: brand.name ? brand.name.slice(0, 1) : '品',
        items: items.map((item) => Object.assign({}, item, {
          imageUrl: item.image && item.image.url ? item.image.url : '',
          initial: (item.name || '服').slice(0, 1)
        }))
      });
    } catch (e) {
      this.setData({
        loading: false,
        error: (e && e.message) || '服务类型加载失败，请稍后重试'
      });
    } finally {
      this.requesting = false;
    }
  },

  onRetry() {
    this.load();
  },

  onServiceTap(e) {
    const id = Number(e.currentTarget.dataset.id);
    const selected = this.data.items.find((item) => Number(item.id) === id) || null;
    if (!selected) return;
    this.setData({ selectedId: id, selected });
  },

  onViewProducts() {
    const selected = this.data.selected;
    if (!selected) return;
    const title = `${this.data.brand ? this.data.brand.name : ''} · ${selected.name}`;
    wx.navigateTo({
      url: `/pages/product-list/index?brandId=${this.data.brandId}&serviceTypeId=${selected.id}&title=${encodeURIComponent(title)}`
    });
  },

  onBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) wx.navigateBack({ delta: 1 });
    else wx.switchTab({ url: '/pages/home/index' });
  }
});
