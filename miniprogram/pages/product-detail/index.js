const api = require('../../utils/api');
const auth = require('../../utils/auth');
const media = require('../../utils/media');

const CONTENT_WIDTH_RPX = 686;
const FULL_WIDTH_RPX = 750;
const HERO_MIN_RPX = 360;
const HERO_MAX_RPX = 480;

function heroHeightFor(item) {
  const width = Number(item && item.width) || 0;
  const height = Number(item && item.height) || 0;
  if (!width || !height) return HERO_MAX_RPX;
  const natural = Math.round((CONTENT_WIDTH_RPX * height) / width);
  return Math.max(HERO_MIN_RPX, Math.min(HERO_MAX_RPX, natural));
}

Page({
  data: {
    loading: true,
    loadError: '',
    productId: 0,
    product: null,
    cases: [],
    hasCases: false,
    heroHeight: HERO_MAX_RPX,
    caseIndex: 0,
    caseCaption: '',
    chips: [],
    price: 0,
    priceNote: '',
    recommend: '',
    description: '',
    hasDescription: false,
    tips: '',
    hasTips: false,
    loggedIn: false,
    coupons: [],
    hasCoupons: false,
    specsPreview: [],
    specsTotal: 0,
    hasSpecs: false,
    relatedBlocks: [],
    hasRelated: false,
    detailBlocks: [],
    hasDetail: false,
    skeletonLines: [0, 1, 2, 3]
  },

  onLoad(options) {
    const productId = Number(options && options.id) || 0;
    this.setData({ productId });
    if (!productId) {
      this.setData({ loading: false, loadError: '缺少产品信息，请返回上一页重试' });
      return;
    }
    this.load();
  },

  async load() {
    if (this.requesting) return;
    this.requesting = true;
    this.setData({ loading: true, loadError: '' });
    try {
      const product = await api.get('/api/products/' + this.data.productId, {}, { silent: true });
      this.applyProduct(product);
    } catch (e) {
      this.setData({ loading: false, loadError: (e && e.message) || '产品详情加载失败，请稍后重试' });
    } finally {
      this.requesting = false;
    }
  },

  applyProduct(product) {
    const rawCases = (product && product.cases) || [];
    const cases = rawCases
      .map((item, index) => {
        const media = item && item.media ? item.media : null;
        return {
          key: media && media.id ? 'case-' + media.id : 'case-' + index,
          url: media && media.url ? media.url : '',
          width: media && media.width ? Number(media.width) : 0,
          height: media && media.height ? Number(media.height) : 0,
          caption: (item && item.caption) || ''
        };
      })
      .filter((item) => !!item.url);

    const relatedBlocks = this.normalizeBlocks((product && product.relatedBlocks) || [], CONTENT_WIDTH_RPX);
    const detailBlocks = this.normalizeBlocks((product && product.detailBlocks) || [], FULL_WIDTH_RPX);

    const specs = ((product && product.specs) || []).slice(0, 6).map((spec, index) => ({
      key: 'spec-' + index,
      label: spec.label || '',
      value: spec.value || ''
    }));

    const chips = [];    if (product && product.serviceTypeName) {
      chips.push({ key: 'chip-service', label: product.serviceTypeName, kind: 'service' });
    }
    if (product && product.brandName) {
      chips.push({ key: 'chip-brand', label: product.brandName, kind: 'brand' });
    }

    const hasCases = cases.length > 0;
    const tips = (product && product.tips) || '';
    const description = (product && product.description) || '';
    const specsTotal = product && product.specs ? product.specs.length : 0;

    this.setData({
      loading: false,
      loadError: '',
      product: product
        ? {
            id: product.id,
            name: product.name || '',
            serviceTypeName: product.serviceTypeName || '',
            brandName: product.brandName || ''
          }
        : null,
      cases,
      hasCases,
      heroHeight: hasCases ? heroHeightFor(cases[0]) : HERO_MAX_RPX,
      caseIndex: 0,
      caseCaption: hasCases ? cases[0].caption : '',
      chips,
      price: (product && product.price) || 0,
      priceNote: (product && product.priceNote) || '',
      recommend: (product && product.recommend) || '',
      description,
      hasDescription: !!description.trim(),
      tips,
      hasTips: !!tips.trim(),
      loggedIn: auth.isLoggedIn(),
      coupons: [],
      hasCoupons: false,
      specsPreview: specs,
      specsTotal,
      hasSpecs: specsTotal > 0,
      relatedBlocks,
      hasRelated: relatedBlocks.length > 0,
      detailBlocks,
      hasDetail: detailBlocks.length > 0
    });
    this.resolveCases(cases);
    this.loadCoupons(product && product.id);
  },

  resolveCases(cases) {
    const seq = (this.casesSeq || 0) + 1;
    this.casesSeq = seq;
    Promise.all(
      cases.map((item) =>
        item.url ? media.resolve(item.url).then((path) => Object.assign({}, item, { displayUrl: path || item.url })) : Promise.resolve(item)
      )
    ).then((resolved) => {
      if (this.casesSeq !== seq) return;
      this.setData({ cases: resolved });
    });
  },

  loadCoupons(productId) {
    if (!productId) return;
    if (!auth.isLoggedIn()) {
      this.setData({ loggedIn: false, coupons: [], hasCoupons: false });
      return;
    }
    this.setData({ loggedIn: true });
    const seq = (this.couponsSeq || 0) + 1;
    this.couponsSeq = seq;
    auth.applicableCoupons(productId).then((coupons) => {
      if (this.couponsSeq !== seq) return;
      this.setData({ coupons, hasCoupons: coupons.length > 0 });
    });
  },

  /** 图文块统一成 {key,type,text|url,caption,displayHeight} */
  normalizeBlocks(blocks, contentWidth) {
    const widthRpx = contentWidth || CONTENT_WIDTH_RPX;
    const result = [];
    (blocks || []).forEach((block, index) => {
      if (!block) return;
      if (block.type === 'text') {
        const text = (block.text || '').trim();
        if (text) result.push({ key: 'block-text-' + index, type: 'text', text });
        return;
      }
      const media = block.media || null;
      if (!media || !media.url) return;
      const width = Number(media.width) || 0;
      const height = Number(media.height) || 0;
      let displayHeight = 420;
      if (width > 0 && height > 0) {
        displayHeight = Math.round((widthRpx * height) / width);
      }
      displayHeight = Math.max(180, Math.min(displayHeight, 1400));
      result.push({
        key: 'block-image-' + (media.id || index),
        type: 'image',
        url: media.url,
        caption: (block.caption || '').trim(),
        displayHeight
      });
    });
    return result;
  },

  onCaseChange(e) {
    const index = e.detail.current;
    const item = this.data.cases[index];
    this.setData({
      caseIndex: index,
      caseCaption: item ? item.caption : '',
      heroHeight: item ? heroHeightFor(item) : HERO_MAX_RPX
    });
  },

  onPreviewCase(e) {
    const urls = this.data.cases.map((item) => item.displayUrl || item.url).filter(Boolean);
    if (!urls.length) return;
    const index = Number(e.currentTarget.dataset.index) || 0;
    wx.previewImage({ urls, current: urls[index] || urls[0] });
  },

  onViewSpecs() {
    if (!this.data.hasSpecs) return;
    if (this.navLock) return;
    this.navLock = true;
    setTimeout(() => {
      this.navLock = false;
    }, 600);
    wx.navigateTo({ url: '/pages/product-specs/index?id=' + this.data.productId });
  },

  onLogin() {
    wx.switchTab({ url: '/pages/mine/index' });
  },

  onRetry() {
    this.load();
  },

  onBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack({ delta: 1 });
    } else {
      wx.switchTab({ url: '/pages/home/index' });
    }
  }
});
