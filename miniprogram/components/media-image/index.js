const media = require('../../utils/media');

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    src: { type: String, value: '' },
    mode: { type: String, value: 'aspectFill' },
    radius: { type: String, value: '0' },
    lazy: { type: Boolean, value: true },
    placeholder: { type: String, value: 'image' },
    background: { type: Boolean, value: false }
  },
  data: {
    displaySrc: '',
    loaded: false,
    failed: false
  },
  observers: {
    src(src) {
      // 父级 setData 重新下发相同地址时不要清空已加载状态，否则图片会一直透明
      if (src === this.lastSrc) return;
      this.lastSrc = src;
      this.resolveSrc(src);
    }
  },
  lifetimes: {
    attached() {
      this.lastSrc = this.data.src;
      this.resolveSrc(this.data.src);
    }
  },
  methods: {
    resolveSrc(src) {
      const seq = (this.resolveSeq || 0) + 1;
      this.resolveSeq = seq;
      this.setData({ displaySrc: '', loaded: false, failed: false });
      if (!src) return;
      media.resolve(src).then((path) => {
        if (this.resolveSeq !== seq) return;
        this.setData({ displaySrc: path || src });
      });
    },
    onLoad() {
      this.setData({ loaded: true });
    },
    onError() {
      this.setData({ failed: true });
    }
  }
});
