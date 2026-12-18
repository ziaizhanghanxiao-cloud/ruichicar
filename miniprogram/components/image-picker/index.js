const api = require('../../utils/api');
const media = require('../../utils/media');
const ui = require('../../utils/ui');

function normalize(list) {
  return (list || [])
    .map((item) => {
      if (!item) return null;
      if (typeof item === 'string') return { id: item, url: '' };
      return item;
    })
    .filter(Boolean);
}

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    value: { type: Array, value: [] },
    max: { type: Number, value: 1 },
    as: { type: String, value: 'staff' },
    hint: { type: String, value: '' },
    theme: { type: String, value: 'light' },
    disabled: { type: Boolean, value: false }
  },
  data: {
    items: [],
    uploading: false,
    progressText: ''
  },
  observers: {
    value(v) {
      this.loadItems(v);
    }
  },
  lifetimes: {
    attached() {
      this.loadItems(this.data.value);
    }
  },
  methods: {
    loadItems(v) {
      const items = normalize(v);
      this.setData({ items });
      const seq = (this.resolveSeq || 0) + 1;
      this.resolveSeq = seq;
      Promise.all(
        items.map((item) =>
          item.url
            ? media.resolve(item.url).then((path) => Object.assign({}, item, { displayUrl: path || item.url }))
            : Promise.resolve(item)
        )
      ).then((resolved) => {
        if (this.resolveSeq !== seq) return;
        this.setData({ items: resolved });
      });
    },
    onChoose() {
      if (this.data.disabled || this.data.uploading) return;
      const remain = this.data.max - this.data.items.length;
      if (remain <= 0) {
        ui.toast(`最多上传 ${this.data.max} 张图片`);
        return;
      }
      this.pickMedia(remain);
    },

    pickMedia(remain) {
      wx.chooseMedia({
        count: remain,
        mediaType: ['image'],
        sizeType: ['original'],
        sourceType: ['album', 'camera'],
        success: (res) => this.uploadAll(res.tempFiles || []),
        fail: () => {}
      });
    },

    async uploadAll(files) {
      if (!files.length) return;
      this.setData({ uploading: true, progressText: files.length > 1 ? `上传中 0/${files.length}` : '上传中' });
      const added = [];
      try {
        for (let i = 0; i < files.length; i++) {
          const filePath = files[i].tempFilePath;
          const mediaItem = await api.uploadImage(filePath, { as: this.data.as });
          added.push(Object.assign({}, mediaItem, { displayUrl: filePath }));
          this.setData({ progressText: `上传中 ${i + 1}/${files.length}` });
        }
        const next = this.data.items.concat(added).slice(-this.data.max);
        this.setData({ items: next });
        this.triggerEvent('change', { value: next });
      } catch (e) {
        console.error('[image-picker] 图片上传失败', e);
        ui.toast((e && e.message) || '图片上传失败，请重试');
      } finally {
        this.setData({ uploading: false, progressText: '' });
      }
    },
    onRemove(e) {
      const index = e.currentTarget.dataset.index;
      const next = this.data.items.slice();
      next.splice(index, 1);
      this.setData({ items: next });
      this.triggerEvent('change', { value: next });
    },
    onPreview(e) {
      const index = e.currentTarget.dataset.index;
      const urls = this.data.items.map((i) => i.displayUrl || i.url).filter(Boolean);
      if (!urls.length) return;
      const current = this.data.items[index] && (this.data.items[index].displayUrl || this.data.items[index].url);
      wx.previewImage({ urls, current: current || urls[0] });
    },
    onRetry() {
      this.onChoose();
    }
  }
});



