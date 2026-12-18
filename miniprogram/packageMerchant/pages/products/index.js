const staff = require('../../../utils/staff');
const ui = require('../../../utils/ui');
const format = require('../../../utils/format');

const PAGE_SIZE = 20;

const STATUS_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: '1', label: '在架' },
  { value: '0', label: '已下架' }
];

/** 筛选选项：「全部」占位 + 真实列表 */
function toOptions(list) {
  const options = [{ id: 0, name: '全部' }];
  (Array.isArray(list) ? list : []).forEach((item) => {
    if (!item || item.id === undefined || item.id === null) return;
    options.push({ id: Number(item.id), name: item.name || '' });
  });
  return options;
}

function statusLabel(value) {
  for (let i = 0; i < STATUS_OPTIONS.length; i += 1) {
    if (STATUS_OPTIONS[i].value === value) return STATUS_OPTIONS[i].label;
  }
  return '';
}

Page({
  data: {
    navTitle: '产品管理',
    keyword: '',
    keywordInput: '',
    serviceTypeOptions: [{ id: 0, name: '全部' }],
    brandOptions: [{ id: 0, name: '全部' }],
    statusOptions: STATUS_OPTIONS,
    optionsLoading: true,
    optionsError: '',
    filterOpen: false,
    stagedServiceTypeId: 0,
    stagedBrandId: 0,
    stagedStatus: 'all',
    serviceTypeId: 0,
    brandId: 0,
    activeStatus: 'all',
    filterSummary: '',
    filterCount: 0,
    items: [],
    total: 0,
    page: 1,
    hasMore: true,
    loading: true,
    loadingMore: false,
    empty: false,
    error: '',
    emptyTitle: '',
    emptyDesc: '',
    emptyAction: ''
  },

  onLoad() {
    this.seq = 0;
    this.loadedOnce = false;
    this.deleting = false;
    this.optionsLoaded = false;
  },

  onShow() {
    if (!staff.guard()) return;
    this.loadOptions();
    this.reload({ silent: !!this.loadedOnce });
  },

  onUnload() {
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
  },

  /* ---------------- 筛选选项 ---------------- */

  async loadOptions() {
    if (this.optionsLoaded || this.optionsFetching) return;
    this.optionsFetching = true;
    this.setData({ optionsLoading: true });
    try {
      const [types, brands] = await Promise.all([
        staff.get('/api/admin/service-types', {}, { silent: true }),
        staff.get('/api/admin/product-brands', {}, { silent: true })
      ]);
      this.optionsLoaded = true;
      this.setData({
        serviceTypeOptions: toOptions(types),
        brandOptions: toOptions(brands),
        optionsLoading: false,
        optionsError: ''
      });
      this.updateFilterSummary();
    } catch (e) {
      // 筛选选项失败不阻塞产品列表，可在筛选弹层内重试
      this.setData({
        optionsLoading: false,
        optionsError: (e && e.message) || '筛选选项加载失败'
      });
    } finally {
      this.optionsFetching = false;
    }
  },

  onRetryOptions() {
    this.optionsLoaded = false;
    this.loadOptions();
  },

  /* ---------------- 列表加载 ---------------- */

  async reload(options = {}) {
    const seq = (this.seq += 1);
    const keep = !!options.silent && this.data.items.length > 0;
    this.setData({
      loading: !keep,
      loadingMore: false,
      error: keep ? this.data.error : '',
      empty: false
    });
    try {
      const data = await this.fetchPage(1);
      if (seq !== this.seq) return;
      const items = ((data && data.items) || []).map((item) => this.decorateItem(item));
      const total = Number(data && data.total) || 0;
      this.loadedOnce = true;
      this.setData(
        Object.assign(
          {
            items,
            total,
            page: 1,
            hasMore: items.length < total,
            loading: false,
            loadingMore: false,
            empty: items.length === 0
          },
          items.length === 0 ? this.emptyCopy() : {}
        )
      );
    } catch (e) {
      if (seq !== this.seq) return;
      const message = (e && e.message) || '产品加载失败，请稍后重试';
      if (keep) {
        this.setData({ loading: false });
        ui.toast(message);
      } else {
        this.setData({ loading: false, empty: false, error: message });
      }
    }
  },

  async loadMore() {
    if (this.data.loading || this.data.loadingMore || !this.data.hasMore) return;
    const seq = this.seq;
    const next = this.data.page + 1;
    this.setData({ loadingMore: true });
    try {
      const data = await this.fetchPage(next);
      if (seq !== this.seq) return;
      const more = ((data && data.items) || []).map((item) => this.decorateItem(item));
      const items = this.data.items.concat(more);
      const total = Number(data && data.total) || this.data.total;
      this.setData({
        items,
        total,
        page: next,
        hasMore: items.length < total,
        loadingMore: false
      });
    } catch (e) {
      if (seq !== this.seq) return;
      this.setData({ loadingMore: false });
      ui.toast((e && e.message) || '加载更多失败，请稍后重试');
    }
  },

  fetchPage(page) {
    const params = { page, pageSize: PAGE_SIZE };
    if (this.data.keyword) params.keyword = this.data.keyword;
    if (this.data.serviceTypeId) params.serviceTypeId = this.data.serviceTypeId;
    if (this.data.brandId) params.brandId = this.data.brandId;
    if (this.data.activeStatus !== 'all') params.status = this.data.activeStatus;
    return staff.get('/api/admin/products', params, { silent: true });
  },

  decorateItem(raw) {
    const item = raw || {};
    const cover = item.cover || null;
    return {
      id: Number(item.id) || 0,
      name: item.name || '',
      price: Number(item.price) || 0,
      priceNote: item.priceNote || '',
      serviceTypeName: item.serviceTypeName || '',
      brandName: item.brandName || '',
      coverUrl: cover && cover.url ? cover.url : '',
      caseCount: Number(item.caseCount) || 0,
      status: Number(item.status) === 1 ? 1 : 0,
      switching: false,
      updatedText: item.updatedAt ? format.fromNow(item.updatedAt) : ''
    };
  },

  emptyCopy() {
    const hasFilter = this.hasActiveFilter();
    if (hasFilter) {
      return {
        emptyTitle: '没有符合条件的产品',
        emptyDesc: '换个关键词，或调整服务类型、品牌、上架状态后重试',
        emptyAction: '清除筛选'
      };
    }
    return {
      emptyTitle: '还没有产品',
      emptyDesc: '新增第一个产品，它会出现在客户端产品页',
      emptyAction: '新增产品'
    };
  },

  onReachBottom() {
    this.loadMore();
  },

  /* ---------------- 搜索 ---------------- */

  onKeywordInput(e) {
    const value = e.detail.value || '';
    this.setData({ keywordInput: value });
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.searchTimer = null;
      this.applyKeyword(value);
    }, 420);
  },

  onSearchConfirm(e) {
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    this.applyKeyword(e.detail.value || this.data.keywordInput);
  },

  onKeywordClear() {
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    this.applyKeyword('');
  },

  applyKeyword(raw) {
    const keyword = String(raw || '').trim();
    if (keyword === this.data.keyword) return;
    this.setData({ keyword, keywordInput: keyword });
    this.reload();
  },

  /* ---------------- 筛选弹层 ---------------- */

  onFilterOpen() {
    this.setData({
      filterOpen: true,
      stagedServiceTypeId: this.data.serviceTypeId,
      stagedBrandId: this.data.brandId,
      stagedStatus: this.data.activeStatus
    });
  },

  onFilterClose() {
    this.setData({ filterOpen: false });
  },

  onStageServiceType(e) {
    this.setData({ stagedServiceTypeId: Number(e.currentTarget.dataset.id) || 0 });
  },

  onStageBrand(e) {
    this.setData({ stagedBrandId: Number(e.currentTarget.dataset.id) || 0 });
  },

  onStageStatus(e) {
    this.setData({ stagedStatus: e.currentTarget.dataset.value || 'all' });
  },

  onFilterReset() {
    this.setData({ stagedServiceTypeId: 0, stagedBrandId: 0, stagedStatus: 'all' });
  },

  onFilterApply() {
    const serviceTypeId = Number(this.data.stagedServiceTypeId) || 0;
    const brandId = Number(this.data.stagedBrandId) || 0;
    this.setData({
      serviceTypeId,
      brandId,
      activeStatus: this.data.stagedStatus,
      filterOpen: false
    });
    this.updateFilterSummary();
    this.reload();
  },

  onClearFilters() {
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    this.setData({
      keyword: '',
      keywordInput: '',
      serviceTypeId: 0,
      brandId: 0,
      activeStatus: 'all',
      stagedServiceTypeId: 0,
      stagedBrandId: 0,
      stagedStatus: 'all'
    });
    this.updateFilterSummary();
    this.reload();
  },

  hasActiveFilter() {
    return !!(this.data.keyword || this.data.serviceTypeId || this.data.brandId || this.data.activeStatus !== 'all');
  },

  findOption(options, id) {
    const target = Number(id) || 0;
    if (!target) return null;
    for (let i = 0; i < (options || []).length; i += 1) {
      if (options[i].id === target) return options[i];
    }
    return null;
  },

  updateFilterSummary() {
    const names = [];
    const type = this.findOption(this.data.serviceTypeOptions, this.data.serviceTypeId);
    if (type) names.push(type.name);
    const brand = this.findOption(this.data.brandOptions, this.data.brandId);
    if (brand) names.push(brand.name);
    if (this.data.activeStatus !== 'all') names.push(statusLabel(this.data.activeStatus));
    this.setData({ filterSummary: names.join(' · '), filterCount: names.length });
  },

  onEmptyAction() {
    if (this.hasActiveFilter()) this.onClearFilters();
    else this.onCreate();
  },

  onRetry() {
    this.reload();
  },

  /* ---------------- 行操作 ---------------- */

  onEdit(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!id) return;
    wx.navigateTo({ url: `/packageMerchant/pages/product-edit/index?id=${id}` });
  },

  onCreate() {
    wx.navigateTo({ url: '/packageMerchant/pages/product-edit/index' });
  },

  async onDelete(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!id || this.deleting) return;
    let item = null;
    for (let i = 0; i < this.data.items.length; i += 1) {
      if (this.data.items[i].id === id) {
        item = this.data.items[i];
        break;
      }
    }
    if (!item) return;
    const ok = await ui.confirm({
      title: '删除产品',
      content: `确定删除「${item.name}」？删除后无法恢复。`,
      confirmText: '删除',
      confirmColor: '#d9534f'
    });
    if (!ok) return;
    this.deleting = true;
    wx.showLoading({ title: '删除中', mask: true });
    try {
      await staff.del(`/api/admin/products/${id}`, {}, { silent: true });
      wx.hideLoading();
      const items = this.data.items.filter((row) => row.id !== id);
      this.setData({ items, total: Math.max(0, this.data.total - 1) });
      ui.toast('产品已删除');
      if (!items.length) this.reload();
    } catch (err) {
      wx.hideLoading();
      ui.toast((err && err.message) || '删除失败，请稍后重试');
    } finally {
      this.deleting = false;
    }
  },

  async onToggleStatus(e) {
    const index = Number(e.currentTarget.dataset.index);
    const item = this.data.items[index];
    if (!item || item.switching) return;
    const prev = item.status;
    const next = prev === 1 ? 0 : 1;
    this.setData({
      [`items[${index}].status`]: next,
      [`items[${index}].switching`]: true
    });
    try {
      await staff.patch(`/api/admin/products/${item.id}/status`, { status: next }, { silent: true });
      const current = this.findItemIndex(item.id);
      if (current >= 0) this.setData({ [`items[${current}].switching`]: false });
      ui.toast(next === 1 ? '产品已上架' : '产品已下架');
      // 处于状态筛选时，刷新列表以保证筛选结果准确
      if (this.data.activeStatus !== 'all') this.reload({ silent: true });
    } catch (err) {
      const current = this.findItemIndex(item.id);
      if (current >= 0) {
        this.setData({
          [`items[${current}].status`]: prev,
          [`items[${current}].switching`]: false
        });
      }
      ui.toast((err && err.message) || '上下架失败，请稍后重试');
    }
  },

  findItemIndex(id) {
    for (let i = 0; i < this.data.items.length; i += 1) {
      if (this.data.items[i].id === id) return i;
    }
    return -1;
  }
});
