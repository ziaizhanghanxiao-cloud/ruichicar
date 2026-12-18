Component({
  options: { multipleSlots: true, styleIsolation: 'apply-shared' },
  properties: {
    show: { type: Boolean, value: false },
    title: { type: String, value: '' },
    subtitle: { type: String, value: '' },
    closeable: { type: Boolean, value: true },
    theme: { type: String, value: 'light' },
    maxHeight: { type: String, value: '82vh' },
    footer: { type: Boolean, value: false }
  },
  methods: {
    onMask() {
      if (this.data.closeable) this.triggerEvent('close');
    },
    onClose() {
      this.triggerEvent('close');
    },
    noop() {}
  }
});
