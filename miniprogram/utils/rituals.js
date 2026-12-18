const media = require('./media');

const BRAND_LOGOS = {
  '01': { src: '/assets/ritual/uppf.png', className: 'logo-uppf' },
  '02': { src: '/assets/ritual/ax-film.png', className: 'logo-ax' },
  '03': { src: '/assets/ritual/v-kool.png', className: 'logo-vkool' }
};

function moneyText(cents) {
  const value = Math.round(Number(cents || 0) / 100);
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function decoratePackage(item) {
  const brandLogo = BRAND_LOGOS[item.key] || { src: '', className: '' };
  return Object.assign({}, item, {
    priceText: moneyText(item.price),
    originalPriceText: item.originalPrice ? moneyText(item.originalPrice) : '',
    brandLogo: brandLogo.src,
    logoClass: brandLogo.className,
    isRecommended: !!item.recommended,
    modules: (item.modules || []).map((module, index) => ({
      key: 'module-' + index,
      label: module.label || '',
      value: module.value || ''
    })),
    gifts: item.gifts || []
  });
}

function blockKey(block, index) {
  return 'block-' + index + '-' + (block.type || 'text');
}

function normalizeBlocks(blocks) {
  return (blocks || []).map((block, index) => {
    const item = Object.assign({}, block, { key: blockKey(block, index) });
    if (block.type === 'list') item.items = block.items || [];
    if (block.type === 'image') {
      item.displayUrl = block.media && block.media.url ? block.media.url : '';
      item.width = block.media && block.media.width ? Number(block.media.width) : 0;
      item.height = block.media && block.media.height ? Number(block.media.height) : 0;
      item.aspectRatio = item.width && item.height ? item.width / item.height : 0;
    }
    return item;
  });
}

async function resolveBlocks(blocks) {
  const list = normalizeBlocks(blocks);
  await Promise.all(
    list
      .filter((block) => block.type === 'image' && block.displayUrl)
      .map(async (block) => {
        block.displayUrl = await media.resolve(block.displayUrl).catch(() => block.displayUrl);
      })
  );
  return list;
}

async function loadDetail(key) {
  const api = require('./api');
  const data = await api.get('/api/rituals/' + encodeURIComponent(key), {}, { silent: true });
  const pkg = decoratePackage(data.package || {});
  const detail = data.detail || null;
  return {
    package: pkg,
    detail,
    title: (detail && detail.title) || pkg.name || '',
    blocks: detail ? await resolveBlocks(detail.blocks) : []
  };
}

module.exports = {
  moneyText,
  decoratePackage,
  normalizeBlocks,
  resolveBlocks,
  loadDetail
};
