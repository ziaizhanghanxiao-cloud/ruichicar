Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    icon: { type: String, value: 'box' },
    title: { type: String, value: '这里还空着' },
    desc: { type: String, value: '' },
    actionText: { type: String, value: '' },
    theme: { type: String, value: 'light' }
  },
  methods: {
    onAction() {
      this.triggerEvent('action');
    }
  }
});
