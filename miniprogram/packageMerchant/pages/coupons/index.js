const staff = require('../../../utils/staff');
const ui = require('../../../utils/ui');

function discountLabel(item) {
  if (item.discountType === 'percent') {
    const v = Number(item.discountValue) / 10;
    return (Number.isInteger(v) ? v : v.toFixed(1)) + '折';
  }
  if (item.discountType === 'amount') return '立减 ¥' + (Number(item.discountValue) / 100).toFixed(2);
  if (item.discountType === 'free') return '免费';
  return item.productText || '优惠';
}

function emptyForm() {
  return {
    name: '',
    productText: '',
    scopeType: 'product',
    discountType: 'percent',
    discountValueInput: '',
    description: '',
    selectedProductIds: []
  };
}

Page({
  data: {
    loading: true,
    error: '',
    items: [],
    products: [],
    productChoices: [],
    productKeyword: '',
    showSheet: false,
    editingId: 0,
    saving: false,
    form: emptyForm(),
    formError: '',
    discountTypes: [
      { value: 'percent', label: '折扣' },
      { value: 'amount', label: '立减金额' },
      { value: 'free', label: '免费' }
    ],
    discountIndex: 0,
    selectedCount: 0,
    showMergeSheet: false,
    mergeTarget: null,
    mergeChoices: [],
    merging: false
  },

  onShow() {
    if (!staff.guard()) return;
    this.load();
  },

  async load() {
    this.setData({ loading: true, error: '' });
    try {
      const [coupons, products] = await Promise.all([
        staff.get('/api/admin/coupons', {}, { silent: true }),
        this.loadAllProducts()
      ]);
      this.setData({
        loading: false,
        items: (coupons.items || []).map((item) => Object.assign({}, item, { discountLabel: discountLabel(item) })),
        products: products.map((item) => ({ id: item.id, name: item.name, brandName: item.brandName }))
      });
      this.buildProductChoices([]);
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '卡券加载失败' });
    }
  },

  async loadAllProducts() {
    const all = [];
    let page = 1;
    let total = Infinity;
    while (all.length < total && page <= 20) {
      const result = await staff.get(
        '/api/admin/products',
        { page, pageSize: 50, status: 'all' },
        { silent: true },
      );
      const items = (result && result.items) || [];
      total = Number((result && result.total) || 0);
      all.push(...items);
      if (!items.length) break;
      page += 1;
    }
    return all;
  },

  buildProductChoices(selectedIds) {
    const selected = new Set((selectedIds || []).map((id) => Number(id)));
    this.allProductChoices = (this.data.products || []).map((item) =>
      Object.assign({}, item, { selected: selected.has(Number(item.id)) })
    );
    this.applyProductFilter();
  },

  applyProductFilter() {
    const keyword = String(this.productKeyword || '').trim().toLowerCase();
    const list = keyword
      ? (this.allProductChoices || []).filter((item) =>
          `${item.name || ''} ${item.brandName || ''}`.toLowerCase().includes(keyword)
        )
      : this.allProductChoices || [];
    this.setData({ productChoices: list });
  },

  onProductKeywordInput(e) {
    this.productKeyword = e.detail.value || '';
    this.setData({ productKeyword: this.productKeyword });
    this.applyProductFilter();
  },

  onRetry() {
    this.load();
  },

  openCreate() {
    this.productKeyword = '';
    this.setData({
      showSheet: true,
      editingId: 0,
      form: emptyForm(),
      discountIndex: 0,
      selectedCount: 0,
      formError: '',
      productKeyword: ''
    });
    this.buildProductChoices([]);
  },

  openEdit(e) {
    const id = Number(e.currentTarget.dataset.id);
    const item = this.data.items.filter((c) => Number(c.id) === id)[0];
    if (!item) return;
    this.productKeyword = '';
    const discountIndex = ['percent', 'amount', 'free'].indexOf(item.discountType);
    this.setData({
      showSheet: true,
      editingId: id,
      productKeyword: '',
      form: {
        name: item.name,
        productText: item.productText,
        scopeType: item.scopeType,
        discountType: item.discountType,
        discountValueInput:
          item.discountType === 'percent'
            ? String(Number(item.discountValue) / 10)
            : item.discountType === 'amount'
              ? String(Number(item.discountValue) / 100)
              : '',
        description: item.description || '',
        selectedProductIds: item.products.map((p) => Number(p.id))
      },
      discountIndex: discountIndex >= 0 ? discountIndex : 0,
      selectedCount: item.products.length,
      formError: ''
    });
    this.buildProductChoices(item.products.map((p) => Number(p.id)));
  },

  onClose() {
    if (this.data.saving) return;
    this.setData({ showSheet: false });
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: e.detail.value, formError: '' });
  },

  onDiscountChange(e) {
    const index = Number(e.detail.value);
    const type = this.data.discountTypes[index].value;
    this.setData({ discountIndex: index, 'form.discountType': type, formError: '' });
  },

  onScopeChange(e) {
    const type = e.currentTarget.dataset.type;
    this.setData({ 'form.scopeType': type });
    if (type === 'general') {
      this.setData({ 'form.selectedProductIds': [], selectedCount: 0 });
      this.buildProductChoices([]);
    }
  },

  toggleProduct(e) {
    if (this.data.form.scopeType !== 'product') return;
    const id = Number(e.currentTarget.dataset.id);
    const ids = (this.data.form.selectedProductIds || []).slice();
    const index = ids.indexOf(id);
    if (index >= 0) ids.splice(index, 1);
    else ids.push(id);
    this.setData({ 'form.selectedProductIds': ids, selectedCount: ids.length });
    this.buildProductChoices(ids);
  },

  buildPayload() {
    const form = this.data.form;
    const name = String(form.name || '').trim();
    const productText = String(form.productText || '').trim();
    if (!name) return { error: '请填写卡券名称' };
    if (!productText) return { error: '请填写产品优惠文案' };
    let discountValue = 0;
    if (form.discountType === 'percent') {
      const n = Number(form.discountValueInput);
      if (!Number.isFinite(n) || n <= 0 || n > 10) return { error: '折扣需为 0~10 之间的数字，如 9' };
      discountValue = Math.round(n * 10);
    } else if (form.discountType === 'amount') {
      const n = Number(form.discountValueInput);
      if (!Number.isFinite(n) || n <= 0) return { error: '请填写有效的立减金额' };
      discountValue = Math.round(n * 100);
    }
    if (form.scopeType === 'product' && !(form.selectedProductIds || []).length) {
      return { error: '请选择适用产品' };
    }
    return {
      payload: {
        name,
        productText,
        scopeType: form.scopeType,
        discountType: form.discountType,
        discountValue,
        description: form.description || '',
        productIds: form.scopeType === 'product' ? form.selectedProductIds : []
      }
    };
  },

  async onSave() {
    if (this.data.saving) return;
    const built = this.buildPayload();
    if (built.error) {
      this.setData({ formError: built.error });
      return;
    }
    this.setData({ saving: true, formError: '' });
    try {
      if (this.data.editingId) {
        await staff.patch(`/api/admin/coupons/${this.data.editingId}`, built.payload, { silent: true });
      } else {
        await staff.post('/api/admin/coupons', built.payload, { silent: true });
      }
      this.setData({ saving: false, showSheet: false });
      ui.toast('卡券已保存', { icon: 'success' });
      this.load();
    } catch (e) {
      this.setData({ saving: false, formError: (e && e.message) || '保存失败' });
    }
  },

  async toggleStatus(e) {
    const id = Number(e.currentTarget.dataset.id);
    const item = this.data.items.filter((c) => Number(c.id) === id)[0];
    if (!item) return;
    const next = item.status === 'active' ? 'disabled' : 'active';
    try {
      await staff.patch(`/api/admin/coupons/${id}`, { status: next }, { silent: true });
      ui.toast(next === 'active' ? '已启用' : '已停用');
      this.load();
    } catch (err) {
      ui.toast((err && err.message) || '操作失败');
    }
  },

  openMerge(e) {
    const id = Number(e.currentTarget.dataset.id);
    const target = this.data.items.filter((c) => Number(c.id) === id)[0];
    if (!target) return;
    this.setData({
      showMergeSheet: true,
      mergeTarget: target,
      mergeChoices: this.data.items
        .filter((c) => Number(c.id) !== id && c.status === 'active')
        .map((c) => ({ id: c.id, name: c.name, checked: false }))
    });
  },

  toggleMerge(e) {
    const id = Number(e.currentTarget.dataset.id);
    this.setData({
      mergeChoices: this.data.mergeChoices.map((item) =>
        Number(item.id) === id ? Object.assign({}, item, { checked: !item.checked }) : item
      )
    });
  },

  closeMerge() {
    if (this.data.merging) return;
    this.setData({ showMergeSheet: false, mergeTarget: null, mergeChoices: [] });
  },

  async onMergeSave() {
    if (this.data.merging || !this.data.mergeTarget) return;
    const sourceIds = this.data.mergeChoices.filter((item) => item.checked).map((item) => item.id);
    if (!sourceIds.length) {
      ui.toast('请选择要合并的卡券');
      return;
    }
    this.setData({ merging: true });
    try {
      await staff.post(
        '/api/admin/coupons/merge',
        { targetId: this.data.mergeTarget.id, sourceIds },
        { silent: true },
      );
      this.setData({ merging: false, showMergeSheet: false, mergeTarget: null, mergeChoices: [] });
      ui.toast('卡券已合并', { icon: 'success' });
      this.load();
    } catch (e) {
      this.setData({ merging: false });
      ui.toast((e && e.message) || '合并失败');
    }
  }
});
