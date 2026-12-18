const staff = require('../../../utils/staff');
const ui = require('../../../utils/ui');

const MAX_CASES = 20;
const MAX_DISCOUNTS = 20;
const MAX_SPECS = 40;
const MAX_BLOCKS = 60;
const MAX_PRICE_CENTS = 10000000; // 100,000 元
const MAX_NAME = 60;
const MAX_PRICE_NOTE = 16;
const MAX_RECOMMEND = 120;
const MAX_CASE_CAPTION = 60;
const MAX_DISCOUNT_TEXT = 60;
const MAX_LONG_TEXT = 2000;
const MAX_SPEC_LABEL = 64;
const MAX_SPEC_VALUE = 500;

const FORM_ERROR_KEYS = [
  'name',
  'serviceTypeId',
  'brandId',
  'price',
  'priceNote',
  'recommend',
  'description',
  'tips',
  'sort',
  'cases',
  'discounts',
  'specs',
  'detailBlocks',
  'relatedBlocks'
];

// 输入框字段 -> 错误键映射（价格输入框叫 priceYuan，错误键叫 price）
const FIELD_ERROR_KEY = { priceYuan: 'price' };
const COUNTER_KEYS = { name: true, priceNote: true, recommend: true, description: true, tips: true };

let keySeq = 0;

function buildVehicleGroups(bootstrap, selectedIds) {
  const selected = new Set((selectedIds || []).map((id) => String(id)));
  return ((bootstrap && bootstrap.vehicleBrands) || []).map((brand) => ({
    id: String(brand.id),
    name: brand.nameEn || brand.name || '',
    models: (brand.models || []).map((model) => ({
      id: String(model.id),
      name: model.name || '',
      checked: selected.has(String(model.id))
    }))
  }));
}

function selectedVehicleIds(groups) {
  const ids = [];
  (groups || []).forEach((group) => {
    (group.models || []).forEach((model) => {
      if (model.checked) ids.push(Number(model.id));
    });
  });
  return ids;
}

function vehicleSummary(groups) {
  const selected = selectedVehicleIds(groups);
  if (!selected.length) return '全部车型';
  const names = [];
  (groups || []).forEach((group) => {
    (group.models || []).forEach((model) => {
      if (model.checked) names.push(model.name);
    });
  });
  return names.join('、');
}

function newKey(prefix) {
  keySeq += 1;
  return `${prefix}-${keySeq}`;
}

function textLen(value) {
  return Array.from(String(value === undefined || value === null ? '' : value)).length;
}

function trimText(value) {
  return String(value === undefined || value === null ? '' : value).trim();
}

function emptyErrors() {
  const errors = {};
  FORM_ERROR_KEYS.forEach((key) => {
    errors[key] = '';
  });
  return errors;
}

function emptyForm() {
  return {
    name: '',
    serviceTypeId: 0,
    brandId: 0,
    priceYuan: '',
    priceNote: '',
    recommend: '',
    description: '',
    tips: '',
    sort: '0',
    status: 1
  };
}

function countersOf(form) {
  return {
    name: textLen(form.name),
    priceNote: textLen(form.priceNote),
    recommend: textLen(form.recommend),
    description: textLen(form.description),
    tips: textLen(form.tips)
  };
}

/** 分 -> 元字符串（整数不带小数点，最多两位小数） */
function centsToYuan(cents) {
  const n = Math.max(0, Math.round(Number(cents) || 0));
  if (n % 100 === 0) return String(n / 100);
  return (n / 100).toFixed(2).replace(/0$/, '');
}

Page({
  data: {
    mode: 'create',
    navTitle: '新增产品',
    saveText: '创建产品',
    pricePreview: 0,
    loading: true,
    loadError: '',
    saving: false,
    dirty: false,
    errorCount: 0,
    errors: emptyErrors(),
    counters: { name: 0, priceNote: 0, recommend: 0, description: 0, tips: 0 },
    form: emptyForm(),
    serviceTypes: [],
    serviceTypeNames: [],
    serviceTypeIndex: -1,
    serviceTypeLabel: '',
    brands: [],
    brandNames: [],
    brandIndex: -1,
    brandLabel: '',
    cases: [],
    discounts: [],
    specs: [],
    detailBlocks: [],
    relatedBlocks: [],
    vehicleGroups: [],
    vehicleSummary: '全部车型',
    showVehicleSheet: false
  },

  onLoad(options) {
    const id = Number(options && options.id) || 0;
    this.productId = id;
    this.dirty = false;
    this.saved = false;
    this.started = false;
    this.setData({
      mode: id ? 'edit' : 'create',
      navTitle: id ? '编辑产品' : '新增产品',
      saveText: id ? '保存修改' : '创建产品'
    });
  },

  onShow() {
    if (!staff.guard()) return;
    if (this.started) return;
    this.started = true;
    this.load();
  },

  onUnload() {
    if (this.backTimer) {
      clearTimeout(this.backTimer);
      this.backTimer = null;
    }
    this.disableLeaveAlert();
  },

  /* ---------------- 数据加载 ---------------- */

  async load() {
    this.setData({ loading: true, loadError: '' });
    const tasks = [
      staff.get('/api/admin/service-types', {}, { silent: true }),
      staff.get('/api/admin/product-brands', {}, { silent: true }),
      staff.get('/api/bootstrap', {}, { silent: true })
    ];
    if (this.productId) {
      tasks.push(staff.get(`/api/admin/products/${this.productId}`, {}, { silent: true }));
    }
    try {
      const results = await Promise.all(tasks);
      const rawTypes = Array.isArray(results[0]) ? results[0] : [];
      const rawBrands = Array.isArray(results[1]) ? results[1] : [];
      const bootstrap = results[2] || {};
      const detail = this.productId ? results[3] : null;

      const serviceTypes = rawTypes
        .filter((item) => item && Number(item.id))
        .map((item) => ({ id: Number(item.id), name: item.name || '' }));
      const brands = rawBrands
        .filter((item) => item && Number(item.id))
        .map((item) => ({ id: Number(item.id), name: item.name || '' }));

      // 编辑时产品引用的类型/品牌若不在库里（例如刚被改名或列表接口异常），补一条以回填 picker
      if (detail) {
        if (detail.serviceType) this.ensureCatalogItem(serviceTypes, detail.serviceType);
        else if (Number(detail.serviceTypeId)) {
          this.ensureCatalogItem(serviceTypes, { id: detail.serviceTypeId, name: detail.serviceTypeName });
        }
        if (detail.brand) this.ensureCatalogItem(brands, detail.brand);
        else if (Number(detail.brandId)) {
          this.ensureCatalogItem(brands, { id: detail.brandId, name: detail.brandName });
        }
      }

      const state = detail ? this.stateFromDetail(detail, serviceTypes, brands) : this.stateForCreate();
      const vehicleGroups = buildVehicleGroups(
        bootstrap,
        detail ? detail.applicableVehicleModelIds || [] : []
      );
      state.vehicleGroups = vehicleGroups;
      state.vehicleSummary = vehicleSummary(vehicleGroups);
      this.setData(
        Object.assign(
          {
            loading: false,
            loadError: '',
            serviceTypes,
            serviceTypeNames: serviceTypes.map((item) => item.name),
            brands,
            brandNames: brands.map((item) => item.name)
          },
          state
        )
      );
    } catch (e) {
      this.setData({
        loading: false,
        loadError: (e && e.message) || '产品加载失败，请重新加载'
      });
    }
  },

  onVehicleOpen() {
    this.setData({ showVehicleSheet: true });
  },

  onVehicleClose() {
    this.setData({ showVehicleSheet: false });
  },

  onVehicleToggle(e) {
    const groupIndex = Number(e.currentTarget.dataset.group);
    const modelIndex = Number(e.currentTarget.dataset.model);
    const groups = this.data.vehicleGroups.map((group, gi) => {
      if (gi !== groupIndex) return group;
      return Object.assign({}, group, {
        models: group.models.map((model, mi) =>
          mi === modelIndex ? Object.assign({}, model, { checked: !model.checked }) : model
        )
      });
    });
    this.setData({ vehicleGroups: groups, vehicleSummary: vehicleSummary(groups) });
    this.markDirty();
  },

  onVehicleAll() {
    const groups = this.data.vehicleGroups.map((group) =>
      Object.assign({}, group, {
        models: group.models.map((model) => Object.assign({}, model, { checked: false }))
      })
    );
    this.setData({ vehicleGroups: groups, vehicleSummary: '全部车型' });
    this.markDirty();
  },

  onGoCoupons() {
    wx.navigateTo({ url: '/packageMerchant/pages/coupons/index' });
  },

  ensureCatalogItem(list, item) {    if (!item) return;
    const id = Number(item.id) || 0;
    if (!id) return;
    for (let i = 0; i < list.length; i += 1) {
      if (Number(list[i].id) === id) return;
    }
    list.unshift({ id, name: item.name || '' });
  },

  indexOfId(list, id) {
    const target = Number(id) || 0;
    if (!target) return -1;
    for (let i = 0; i < list.length; i += 1) {
      if (Number(list[i].id) === target) return i;
    }
    return -1;
  },

  newCase(source) {
    const data = source || {};
    const media = Array.isArray(data.media) ? data.media : [];
    const caption = data.caption || '';
    return {
      key: newKey('case'),
      media,
      caption,
      capLen: textLen(caption),
      err: ''
    };
  },

  newDiscount(text) {
    const value = text || '';
    return { key: newKey('disc'), text: value, len: textLen(value), err: '' };
  },

  newSpec(label, value) {
    return {
      key: newKey('spec'),
      label: label || '',
      value: value || '',
      err: ''
    };
  },

  newBlock(type) {
    return {
      key: newKey('blk'),
      type,
      text: '',
      textLen: 0,
      media: [],
      caption: '',
      capLen: 0,
      err: ''
    };
  },

  previewCents(text) {
    const value = trimText(text);
    if (!/^\d+(\.\d{1,2})?$/.test(value)) return 0;
    const cents = Math.round(Number(value) * 100);
    return cents > MAX_PRICE_CENTS ? 0 : cents;
  },

  mediaOf(media) {
    if (!media || !media.id) return [];
    return [{ id: media.id, url: media.url || '' }];
  },

  blockFromApi(block) {
    if (!block) return null;
    if (block.type === 'text') {
      const item = this.newBlock('text');
      item.text = block.text || '';
      item.textLen = textLen(item.text);
      return item;
    }
    const item = this.newBlock('image');
    item.media = this.mediaOf(block.media);
    item.caption = block.caption || '';
    item.capLen = textLen(item.caption);
    return item;
  },

  stateForCreate() {
    const form = emptyForm();
    return {
      form,
      counters: countersOf(form),
      pricePreview: 0,
      errors: emptyErrors(),
      errorCount: 0,
      serviceTypeIndex: -1,
      serviceTypeLabel: '',
      brandIndex: -1,
      brandLabel: '',
      cases: [this.newCase()],
      discounts: [],
      specs: [],
      detailBlocks: [],
      relatedBlocks: []
    };
  },

  stateFromDetail(detail, serviceTypes, brands) {
    const form = {
      name: detail.name || '',
      serviceTypeId: Number(detail.serviceTypeId) || 0,
      brandId: Number(detail.brandId) || 0,
      priceYuan: centsToYuan(detail.price),
      priceNote: detail.priceNote || '',
      recommend: detail.recommend || '',
      description: detail.description || '',
      tips: detail.tips || '',
      sort: typeof detail.sort === 'number' ? String(detail.sort) : '0',
      status: Number(detail.status) === 0 ? 0 : 1
    };
    const serviceTypeIndex = this.indexOfId(serviceTypes, form.serviceTypeId);
    const brandIndex = this.indexOfId(brands, form.brandId);
    const cases = (Array.isArray(detail.cases) ? detail.cases : []).map((item) => {
      const caption = item && item.caption ? item.caption : '';
      return this.newCase({
        media: this.mediaOf(item && item.media),
        caption
      });
    });
    const discounts = (Array.isArray(detail.discounts) ? detail.discounts : [])
      .filter((text) => typeof text === 'string')
      .map((text) => this.newDiscount(text));
    const specs = (Array.isArray(detail.specs) ? detail.specs : []).map((item) =>
      this.newSpec(item && item.label, item && item.value)
    );
    const detailBlocks = (Array.isArray(detail.detailBlocks) ? detail.detailBlocks : [])
      .map((block) => this.blockFromApi(block))
      .filter(Boolean);
    const relatedBlocks = (Array.isArray(detail.relatedBlocks) ? detail.relatedBlocks : [])
      .map((block) => this.blockFromApi(block))
      .filter(Boolean);

    return {
      form,
      counters: countersOf(form),
      pricePreview: Math.max(0, Math.min(MAX_PRICE_CENTS, Math.round(Number(detail.price) || 0))),
      errors: emptyErrors(),
      errorCount: 0,
      serviceTypeIndex,
      serviceTypeLabel:
        serviceTypeIndex >= 0
          ? serviceTypes[serviceTypeIndex].name
          : (detail.serviceType && detail.serviceType.name) || detail.serviceTypeName || '',
      brandIndex,
      brandLabel:
        brandIndex >= 0
          ? brands[brandIndex].name
          : (detail.brand && detail.brand.name) || detail.brandName || '',
      cases,
      discounts,
      specs,
      detailBlocks,
      relatedBlocks
    };
  },

  onRetry() {
    this.load();
  },

  /* ---------------- 脏数据与离开提醒 ---------------- */

  markDirty() {
    if (this.dirty) return;
    this.dirty = true;
    this.setData({ dirty: true });
    if (typeof wx.enableAlertBeforeUnload === 'function') {
      try {
        wx.enableAlertBeforeUnload({ message: '还有未保存的内容，确定离开吗？' });
      } catch (e) {
        // 低版本基础库不支持时静默忽略
      }
    }
  },

  disableLeaveAlert() {
    if (typeof wx.disableAlertBeforeUnload === 'function') {
      try {
        wx.disableAlertBeforeUnload();
      } catch (e) {
        // 忽略
      }
    }
  },

  /* ---------------- 基础信息 ---------------- */

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    const value = e.detail.value === undefined || e.detail.value === null ? '' : e.detail.value;
    const errorKey = FIELD_ERROR_KEY[field] || field;
    const patch = {};
    patch[`form.${field}`] = value;
    if (COUNTER_KEYS[field]) patch[`counters.${field}`] = textLen(value);
    if (field === 'priceYuan') patch.pricePreview = this.previewCents(value);
    if (this.data.errors[errorKey]) {
      patch[`errors.${errorKey}`] = '';
      patch.errorCount = 0;
    }
    this.setData(patch);
    this.markDirty();
  },

  onStatusChange(e) {
    this.setData({ 'form.status': e.detail.value ? 1 : 0 });
    this.markDirty();
  },

  onServiceTypeChange(e) {
    const index = Number(e.detail.value);
    const item = this.data.serviceTypes[index];
    if (!item) return;
    const patch = {
      'form.serviceTypeId': Number(item.id),
      serviceTypeIndex: index,
      serviceTypeLabel: item.name
    };
    if (this.data.errors.serviceTypeId) {
      patch['errors.serviceTypeId'] = '';
      patch.errorCount = 0;
    }
    this.setData(patch);
    this.markDirty();
  },

  onBrandChange(e) {
    const index = Number(e.detail.value);
    const item = this.data.brands[index];
    if (!item) return;
    const patch = {
      'form.brandId': Number(item.id),
      brandIndex: index,
      brandLabel: item.name
    };
    if (this.data.errors.brandId) {
      patch['errors.brandId'] = '';
      patch.errorCount = 0;
    }
    this.setData(patch);
    this.markDirty();
  },

  /* ---------------- 02 施工案例 ---------------- */

  onCaseAdd() {
    if (this.data.cases.length >= MAX_CASES) {
      ui.toast(`施工案例最多 ${MAX_CASES} 条`);
      return;
    }
    this.setData({
      cases: this.data.cases.concat(this.newCase()),
      'errors.cases': '',
      errorCount: 0
    });
    this.markDirty();
  },

  onCaseRemove(e) {
    this.removeAt('cases', Number(e.currentTarget.dataset.index));
  },

  onCaseMoveUp(e) {
    this.moveAt('cases', Number(e.currentTarget.dataset.index), -1);
  },

  onCaseMoveDown(e) {
    this.moveAt('cases', Number(e.currentTarget.dataset.index), 1);
  },

  onCaseMedia(e) {
    const index = Number(e.currentTarget.dataset.index);
    if (!this.data.cases[index]) return;
    const media = (e.detail && e.detail.value) || [];
    const patch = {};
    patch[`cases[${index}].media`] = media;
    patch[`cases[${index}].err`] = '';
    patch.errorCount = 0;
    this.setData(patch);
    this.markDirty();
  },

  onCaseCaption(e) {
    const index = Number(e.currentTarget.dataset.index);
    if (!this.data.cases[index]) return;
    const value = e.detail.value || '';
    const patch = {};
    patch[`cases[${index}].caption`] = value;
    patch[`cases[${index}].capLen`] = textLen(value);
    patch[`cases[${index}].err`] = '';
    patch.errorCount = 0;
    this.setData(patch);
    this.markDirty();
  },

  /* ---------------- 03 专属优惠 ---------------- */

  onDiscountAdd() {
    if (this.data.discounts.length >= MAX_DISCOUNTS) {
      ui.toast(`专属优惠最多 ${MAX_DISCOUNTS} 条`);
      return;
    }
    this.setData({
      discounts: this.data.discounts.concat(this.newDiscount('')),
      'errors.discounts': '',
      errorCount: 0
    });
    this.markDirty();
  },

  onDiscountRemove(e) {
    this.removeAt('discounts', Number(e.currentTarget.dataset.index));
  },

  onDiscountInput(e) {
    const index = Number(e.currentTarget.dataset.index);
    if (!this.data.discounts[index]) return;
    const value = e.detail.value || '';
    const patch = {};
    patch[`discounts[${index}].text`] = value;
    patch[`discounts[${index}].len`] = textLen(value);
    patch[`discounts[${index}].err`] = '';
    patch.errorCount = 0;
    this.setData(patch);
    this.markDirty();
  },

  /* ---------------- 04 详细参数 ---------------- */

  onSpecAdd() {
    if (this.data.specs.length >= MAX_SPECS) {
      ui.toast(`详细参数最多 ${MAX_SPECS} 行`);
      return;
    }
    this.setData({
      specs: this.data.specs.concat(this.newSpec('', '')),
      'errors.specs': '',
      errorCount: 0
    });
    this.markDirty();
  },

  onSpecRemove(e) {
    this.removeAt('specs', Number(e.currentTarget.dataset.index));
  },

  onSpecMoveUp(e) {
    this.moveAt('specs', Number(e.currentTarget.dataset.index), -1);
  },

  onSpecMoveDown(e) {
    this.moveAt('specs', Number(e.currentTarget.dataset.index), 1);
  },

  onSpecInput(e) {
    const index = Number(e.currentTarget.dataset.index);
    const name = e.currentTarget.dataset.name;
    if (!this.data.specs[index] || (name !== 'label' && name !== 'value')) return;
    const value = e.detail.value || '';
    const patch = {};
    patch[`specs[${index}].${name}`] = value;
    patch[`specs[${index}].err`] = '';
    patch.errorCount = 0;
    this.setData(patch);
    this.markDirty();
  },

  /* ---------------- 05 / 06 图文块 ---------------- */

  blockField(kind) {
    return kind === 'related' ? 'relatedBlocks' : 'detailBlocks';
  },

  onBlockAddText(e) {
    this.addBlock(e.currentTarget.dataset.kind, 'text');
  },

  onBlockAddImage(e) {
    this.addBlock(e.currentTarget.dataset.kind, 'image');
  },

  addBlock(kind, type) {
    const field = this.blockField(kind);
    const list = this.data[field];
    if (list.length >= MAX_BLOCKS) {
      ui.toast(`最多 ${MAX_BLOCKS} 个内容块`);
      return;
    }
    const patch = { errorCount: 0 };
    patch[field] = list.concat(this.newBlock(type));
    patch[`errors.${field}`] = '';
    this.setData(patch);
    this.markDirty();
  },

  onBlockRemove(e) {
    this.removeAt(this.blockField(e.currentTarget.dataset.kind), Number(e.currentTarget.dataset.index));
  },

  onBlockMoveUp(e) {
    this.moveAt(this.blockField(e.currentTarget.dataset.kind), Number(e.currentTarget.dataset.index), -1);
  },

  onBlockMoveDown(e) {
    this.moveAt(this.blockField(e.currentTarget.dataset.kind), Number(e.currentTarget.dataset.index), 1);
  },

  onBlockText(e) {
    const kind = e.currentTarget.dataset.kind;
    const field = this.blockField(kind);
    const index = Number(e.currentTarget.dataset.index);
    if (!this.data[field][index]) return;
    const value = e.detail.value || '';
    const patch = {};
    patch[`${field}[${index}].text`] = value;
    patch[`${field}[${index}].textLen`] = textLen(value);
    patch[`${field}[${index}].err`] = '';
    patch.errorCount = 0;
    this.setData(patch);
    this.markDirty();
  },

  onBlockMedia(e) {
    const kind = e.currentTarget.dataset.kind;
    const field = this.blockField(kind);
    const index = Number(e.currentTarget.dataset.index);
    if (!this.data[field][index]) return;
    const media = (e.detail && e.detail.value) || [];
    const patch = {};
    patch[`${field}[${index}].media`] = media;
    patch[`${field}[${index}].err`] = '';
    patch.errorCount = 0;
    this.setData(patch);
    this.markDirty();
  },

  onBlockCaption(e) {
    const kind = e.currentTarget.dataset.kind;
    const field = this.blockField(kind);
    const index = Number(e.currentTarget.dataset.index);
    if (!this.data[field][index]) return;
    const value = e.detail.value || '';
    const patch = {};
    patch[`${field}[${index}].caption`] = value;
    patch[`${field}[${index}].capLen`] = textLen(value);
    patch[`${field}[${index}].err`] = '';
    patch.errorCount = 0;
    this.setData(patch);
    this.markDirty();
  },

  /* ---------------- 通用列表操作 ---------------- */

  removeAt(field, index) {
    const list = this.data[field];
    if (!list || !(index >= 0 && index < list.length)) return;
    const next = list.slice();
    next.splice(index, 1);
    const patch = { errorCount: 0 };
    patch[field] = next;
    patch[`errors.${field}`] = '';
    this.setData(patch);
    this.markDirty();
  },

  moveAt(field, index, delta) {
    const list = this.data[field];
    if (!list) return;
    const target = index + delta;
    if (index < 0 || index >= list.length || target < 0 || target >= list.length) return;
    const next = list.slice();
    const temp = next[index];
    next[index] = next[target];
    next[target] = temp;
    const patch = {};
    patch[field] = next;
    this.setData(patch);
    this.markDirty();
  },

  /* ---------------- 校验 ---------------- */

  /**
   * 校验整个表单。
   * @returns {{valid:boolean,count:number,errors:object,payload:object|null,display:object}}
   */
  validate() {
    const form = this.data.form;
    const errors = emptyErrors();
    let count = 0;

    const flag = (key, message) => {
      if (errors[key]) return;
      errors[key] = message;
      count += 1;
    };
    const itemError = (item, message) => {
      item.err = message;
      count += 1;
    };

    // 01 基础信息
    const name = trimText(form.name);
    if (!name) flag('name', '请填写产品名称');
    else if (textLen(name) > MAX_NAME) flag('name', `产品名称不能超过 ${MAX_NAME} 个字`);

    if (!Number(form.serviceTypeId)) flag('serviceTypeId', '请选择服务类型');
    if (!Number(form.brandId)) flag('brandId', '请选择品牌');

    const priceText = trimText(form.priceYuan);
    let priceCents = 0;
    if (!priceText) flag('price', '请填写产品价格');
    else if (!/^\d+(\.\d{1,2})?$/.test(priceText)) flag('price', '价格只能填写数字，最多两位小数');
    else {
      priceCents = Math.round(Number(priceText) * 100);
      if (priceCents > MAX_PRICE_CENTS) flag('price', '价格不能超过 100,000 元');
    }

    const priceNote = trimText(form.priceNote);
    if (textLen(priceNote) > MAX_PRICE_NOTE) flag('priceNote', `价格说明不能超过 ${MAX_PRICE_NOTE} 个字`);

    const recommend = trimText(form.recommend);
    if (!recommend) flag('recommend', '请填写推荐语');
    else if (textLen(recommend) > MAX_RECOMMEND) flag('recommend', `推荐语不能超过 ${MAX_RECOMMEND} 个字`);

    const description = trimText(form.description);
    if (textLen(description) > MAX_LONG_TEXT) flag('description', `产品描述不能超过 ${MAX_LONG_TEXT} 个字`);
    const tips = trimText(form.tips);
    if (textLen(tips) > MAX_LONG_TEXT) flag('tips', `温馨提示不能超过 ${MAX_LONG_TEXT} 个字`);

    const sortText = trimText(form.sort);
    let sort = 0;
    if (sortText) {
      if (!/^-?\d+$/.test(sortText)) flag('sort', '排序请填写整数');
      else {
        sort = parseInt(sortText, 10);
        if (sort < -100000 || sort > 100000) flag('sort', '排序需在 -100000 ~ 100000 之间');
      }
    }

    // 02 施工案例
    const cases = this.data.cases.map((item) => Object.assign({}, item, { err: '' }));
    if (!cases.length) flag('cases', '请至少添加一条施工案例');
    cases.forEach((item, index) => {
      const media = item.media && item.media.length ? item.media[0] : null;
      if (!media || !media.id) itemError(item, `请上传第 ${index + 1} 条案例的图片`);
      else if (textLen(trimText(item.caption)) > MAX_CASE_CAPTION) {
        itemError(item, `第 ${index + 1} 条案例的说明不能超过 ${MAX_CASE_CAPTION} 个字`);
      }
    });

    // 03 专属优惠
    const discounts = this.data.discounts.map((item) => {
      const text = trimText(item.text);
      return Object.assign({}, item, { text, len: textLen(text), err: '' });
    });
    const cleanDiscounts = [];
    discounts.forEach((item, index) => {
      if (!item.text) itemError(item, `第 ${index + 1} 条优惠还是空的，请填写或删除`);
      else if (item.len > MAX_DISCOUNT_TEXT) {
        itemError(item, `第 ${index + 1} 条优惠不能超过 ${MAX_DISCOUNT_TEXT} 个字`);
      } else {
        cleanDiscounts.push(item.text);
      }
    });
    if (cleanDiscounts.length > MAX_DISCOUNTS) flag('discounts', `专属优惠最多 ${MAX_DISCOUNTS} 条`);

    // 04 详细参数
    const specs = this.data.specs.map((item) =>
      Object.assign({}, item, {
        label: trimText(item.label),
        value: trimText(item.value),
        err: ''
      })
    );
    const cleanSpecs = [];
    specs.forEach((item, index) => {
      if (!item.label && !item.value) itemError(item, `第 ${index + 1} 行参数为空，请填写或删除`);
      else if (!item.label) itemError(item, `请填写第 ${index + 1} 行的参数名称`);
      else if (!item.value) itemError(item, `请填写第 ${index + 1} 行的参数值`);
      else if (textLen(item.label) > MAX_SPEC_LABEL) itemError(item, '参数名称不能超过 64 个字');
      else if (textLen(item.value) > MAX_SPEC_VALUE) itemError(item, '参数值不能超过 500 个字');
      else cleanSpecs.push({ label: item.label, value: item.value });
    });
    if (cleanSpecs.length > MAX_SPECS) flag('specs', `详细参数最多 ${MAX_SPECS} 行`);

    // 05 / 06 图文块
    const detailResult = this.buildBlocks('detailBlocks', '产品详情');
    const relatedResult = this.buildBlocks('relatedBlocks', '相关信息');
    if (detailResult.issue) {
      count += detailResult.issue;
      if (!errors.detailBlocks) errors.detailBlocks = detailResult.message || '产品详情还有未完成的内容';
    }
    if (relatedResult.issue) {
      count += relatedResult.issue;
      if (!errors.relatedBlocks) errors.relatedBlocks = relatedResult.message || '相关信息还有未完成的内容';
    }

    const display = {
      cases,
      discounts,
      specs,
      detailBlocks: detailResult.items,
      relatedBlocks: relatedResult.items
    };

    if (count > 0) {
      return { valid: false, count, errors, payload: null, display };
    }

    const payload = {
      name,
      serviceTypeId: Number(form.serviceTypeId),
      brandId: Number(form.brandId),
      price: priceCents,
      priceNote,
      recommend,
      description,
      tips,
      discounts: cleanDiscounts,
      cases: cases.map((item) => ({
        mediaId: item.media[0].id,
        caption: trimText(item.caption)
      })),
      specs: cleanSpecs,
      detailBlocks: detailResult.blocks,
      relatedBlocks: relatedResult.blocks,
      applicableVehicleModelIds: selectedVehicleIds(this.data.vehicleGroups),
      sort,
      status: Number(form.status) === 0 ? 0 : 1
    };

    return { valid: true, count: 0, errors, payload, display };
  },

  /** 图文块校验：返回干净的块数组 + 展示用数组 + 问题数 */
  buildBlocks(field, label) {
    const items = this.data[field].map((item) =>
      Object.assign({}, item, {
        text: trimText(item.text),
        caption: trimText(item.caption),
        textLen: textLen(item.text),
        capLen: textLen(item.caption),
        err: ''
      })
    );
    const blocks = [];
    let issue = 0;
    let message = '';
    items.forEach((item, index) => {
      if (item.type === 'text') {
        if (!item.text) item.err = `第 ${index + 1} 段文字还没有内容，请填写或删除`;
        else if (item.textLen > MAX_LONG_TEXT) item.err = `单段文字不能超过 ${MAX_LONG_TEXT} 个字`;
        else blocks.push({ type: 'text', text: item.text });
      } else {
        const media = item.media && item.media.length ? item.media[0] : null;
        if (!media || !media.id) item.err = `第 ${index + 1} 个图片模块还没有图片`;
        else if (item.capLen > MAX_CASE_CAPTION) item.err = '图片说明不能超过 60 个字';
        else blocks.push({ type: 'image', mediaId: media.id, caption: item.caption });
      }
      if (item.err) {
        issue += 1;
        if (!message) message = item.err;
      }
    });
    if (blocks.length > MAX_BLOCKS) {
      issue += 1;
      if (!message) message = `${label}最多 ${MAX_BLOCKS} 个内容块`;
    }
    return { blocks, items, issue, message };
  },

  firstErrorMessage(result) {
    const order = [
      'name',
      'serviceTypeId',
      'brandId',
      'price',
      'priceNote',
      'recommend',
      'description',
      'tips',
      'sort',
      'cases',
      'discounts',
      'specs',
      'detailBlocks',
      'relatedBlocks'
    ];
    for (let i = 0; i < order.length; i += 1) {
      if (result.errors[order[i]]) return result.errors[order[i]];
    }
    const lists = [
      result.display.cases,
      result.display.discounts,
      result.display.specs,
      result.display.detailBlocks,
      result.display.relatedBlocks
    ];
    for (let i = 0; i < lists.length; i += 1) {
      const list = lists[i] || [];
      for (let j = 0; j < list.length; j += 1) {
        if (list[j].err) return list[j].err;
      }
    }
    return '';
  },

  scrollToFirstError() {
    wx.nextTick(() => {
      const query = wx.createSelectorQuery();
      query.select('.is-error').boundingClientRect();
      query.selectViewport().scrollOffset();
      query.exec((res) => {
        const rect = res && res[0];
        const scroll = res && res[1];
        if (!rect) return;
        const top = Math.max(0, rect.top + (scroll ? scroll.scrollTop : 0) - 160);
        wx.pageScrollTo({ scrollTop: top, duration: 240 });
      });
    });
  },

  /* ---------------- 保存 ---------------- */

  async onSave() {
    if (this.data.saving || this.saved) return;
    const result = this.validate();
    this.setData({
      errors: result.errors,
      errorCount: result.count,
      cases: result.display.cases,
      discounts: result.display.discounts,
      specs: result.display.specs,
      detailBlocks: result.display.detailBlocks,
      relatedBlocks: result.display.relatedBlocks
    });
    if (!result.valid) {
      ui.toast(this.firstErrorMessage(result) || '还有未完成的内容，请检查后保存');
      this.scrollToFirstError();
      return;
    }

    const editing = this.data.mode === 'edit' && !!this.productId;
    this.setData({ saving: true });
    wx.showLoading({ title: '保存中', mask: true });
    try {
      let data = null;
      if (editing) {
        data = await staff.patch(`/api/admin/products/${this.productId}`, result.payload, { silent: true, timeout: 30000 });
      } else {
        data = await staff.post('/api/admin/products', result.payload, { silent: true, timeout: 30000 });
      }
      wx.hideLoading();
      this.disableLeaveAlert();
      this.dirty = false;
      this.saved = true;
      const createdId = data && data.id ? Number(data.id) : 0;
      if (!this.productId && createdId) this.productId = createdId;
      this.setData({ saving: false, dirty: false, errorCount: 0 });
      ui.toast(editing ? '产品已保存' : '产品已创建');
      this.backTimer = setTimeout(() => {
        this.backTimer = null;
        this.leavePage();
      }, 700);
    } catch (err) {
      wx.hideLoading();
      this.setData({ saving: false });
      ui.toast((err && err.message) || '保存失败，请检查内容后重试');
    }
  },

  leavePage() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack({ delta: 1 });
    } else {
      wx.redirectTo({ url: '/packageMerchant/pages/products/index' });
    }
  }
});
