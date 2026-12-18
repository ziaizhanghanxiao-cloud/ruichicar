const format = require('../../utils/format');

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    value: { type: Number, value: 0 },
    note: { type: String, value: '' },
    size: { type: String, value: 'md' }, // sm | md | lg
    theme: { type: String, value: 'dark' }
  },
  data: {
    text: '0'
  },
  observers: {
    value(v) {
      this.setData({ text: format.priceNumber(v) });
    }
  },
  lifetimes: {
    attached() {
      this.setData({ text: format.priceNumber(this.data.value) });
    }
  }
});
