const staff = require('../../../utils/staff');
const ui = require('../../../utils/ui');

let seq = 0;

const BLOCK_LABELS = {
  heading: '标题块',
  paragraph: '段落块',
  list: '列表块',
  image: '图片块',
  divider: '分割线'
};

function nextId() {
  seq += 1;
  return 'block-' + Date.now() + '-' + seq;
}

function normalizeBlock(block) {
  const type = block.type || 'paragraph';
  const item = {
    id: nextId(),
    type,
    label: BLOCK_LABELS[type] || '正文块',
    text: block.text || '',
    itemsText: Array.isArray(block.items) ? block.items.join('\n') : '',
    images: block.media ? [block.media] : [],
    caption: block.caption || ''
  };
  return item;
}

Page({
  data: {
    loading: true,
    error: '',
    key: '',
    package: null,
    title: '',
    blocks: [],
    saving: false,
    saveStatus: '',
    blockLabels: {
      heading: '标题块',
      paragraph: '段落块',
      list: '列表块',
      image: '图片块',
      divider: '分割线'
    }
  },

  onLoad(options) {
    const key = (options && options.key) || '';
    this.setData({ key });
    if (!key) {
      this.setData({ loading: false, error: '缺少套餐信息' });
      return;
    }
    this.load();
  },

  onShow() {
    if (!staff.guard()) return;
  },

  async load() {
    this.setData({ loading: true, error: '' });
    try {
      const data = await staff.get(
        '/api/admin/rituals/' + encodeURIComponent(this.data.key),
        {},
        { silent: true }
      );
      const detail = data.detail || {};
      this.setData({
        loading: false,
        package: data.package || null,
        title: detail.title || '',
        blocks: (detail.blocks || []).map(normalizeBlock)
      });
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '套餐详情加载失败' });
    }
  },

  onRetry() {
    this.load();
  },

  onTitleInput(e) {
    this.setData({ title: e.detail.value || '' });
  },

  onBlockTextInput(e) {
    const index = Number(e.currentTarget.dataset.index);
    const field = e.currentTarget.dataset.field;
    if (!Number.isInteger(index) || !field) return;
    this.setData({ ['blocks[' + index + '].' + field]: e.detail.value || '' });
  },

  onBlockImageChange(e) {
    const index = Number(e.currentTarget.dataset.index);
    if (!Number.isInteger(index)) return;
    const value = (e.detail && e.detail.value) || [];
    this.setData({ ['blocks[' + index + '].images']: value });
  },

  addBlock(e) {
    const type = e.currentTarget.dataset.type;
    if (!type) return;
    const block = normalizeBlock({ type });
    if (type === 'heading') block.text = '小标题';
    if (type === 'paragraph') block.text = '';
    if (type === 'list') block.itemsText = '';
    const blocks = this.data.blocks.concat(block);
    this.setData({ blocks });
  },

  moveBlock(e) {
    const index = Number(e.currentTarget.dataset.index);
    const direction = Number(e.currentTarget.dataset.direction);
    const target = index + direction;
    const blocks = this.data.blocks.slice();
    if (!blocks[index] || !blocks[target]) return;
    const tmp = blocks[index];
    blocks[index] = blocks[target];
    blocks[target] = tmp;
    this.setData({ blocks });
  },

  async removeBlock(e) {
    const index = Number(e.currentTarget.dataset.index);
    const blocks = this.data.blocks.slice();
    if (!blocks[index]) return;
    const ok = await ui.confirm({ title: '删除内容', content: '确定删除这个内容块吗？' });
    if (!ok) return;
    blocks.splice(index, 1);
    this.setData({ blocks });
  },

  buildBlocks() {
    const blocks = [];
    for (const block of this.data.blocks) {
      if (block.type === 'heading' || block.type === 'paragraph') {
        const text = String(block.text || '').trim();
        if (text) blocks.push({ type: block.type, text });
      } else if (block.type === 'list') {
        const items = String(block.itemsText || '')
          .split('\n')
          .map((item) => item.trim())
          .filter(Boolean);
        if (items.length) blocks.push({ type: 'list', items });
      } else if (block.type === 'image') {
        const image = block.images && block.images[0];
        if (image && image.id) {
          blocks.push({ type: 'image', mediaId: image.id, caption: String(block.caption || '').trim() });
        }
      } else if (block.type === 'divider') {
        blocks.push({ type: 'divider' });
      }
    }
    return blocks;
  },

  async save(e) {
    if (this.data.saving) return;
    const status = e.currentTarget.dataset.status === 'published' ? 'published' : 'draft';
    const title = String(this.data.title || '').trim();
    if (!title) {
      ui.toast('请填写详情标题');
      return;
    }
    const blocks = this.buildBlocks();
    if (status === 'published' && !blocks.length) {
      ui.toast('发布前请先添加正文内容');
      return;
    }
    this.setData({ saving: true, saveStatus: status });
    try {
      await staff.put(
        '/api/admin/rituals/' + encodeURIComponent(this.data.key),
        { title, blocks, status },
        { silent: true }
      );
      this.setData({ saving: false, saveStatus: '' });
      ui.toast(status === 'published' ? '已发布' : '已保存草稿');
      if (status === 'published') {
        setTimeout(() => wx.navigateBack({ delta: 1 }), 500);
      }
    } catch (err) {
      this.setData({ saving: false, saveStatus: '' });
      ui.toast((err && err.message) || '保存失败，请重试');
    }
  }
});
