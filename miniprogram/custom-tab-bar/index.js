Component({
  data: {
    selected: 0,
    hidden: false,
    list: [
      { pagePath: '/pages/home/index', text: '首页', icon: 'home' },
      { pagePath: '/pages/products/index', text: '产品', icon: 'bag' },
      { pagePath: '/pages/ritual/index', text: '礼遇', icon: 'sparkle' },
      { pagePath: '/pages/mine/index', text: '我的', icon: 'user' }
    ]
  },
  methods: {
    onTap(e) {
      const index = Number(e.currentTarget.dataset.index);
      const item = this.data.list[index];
      if (!item) return;
      if (index === this.data.selected) {
        wx.pageScrollTo({ scrollTop: 0, duration: 260 });
        return;
      }
      wx.switchTab({ url: item.pagePath });
    }
  }
});
