Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    item: { type: Object, value: null }
  },
  data: {
    initial: '品'
  },
  observers: {
    item(item) {
      this.setData({ initial: String((item && item.brandName) || '品').slice(0, 1) });
    }
  },
  methods: {
    onTap() {
      if (!this.data.item) return;
      this.triggerEvent('tap', { id: this.data.item.id });
    }
  }
});
