Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    show: { type: Boolean, value: false },
    pages: { type: Array, value: [] },
    dismissing: { type: Boolean, value: false }
  },
  data: {
    phase: 'closed',
    page: 0,
    currentPage: null,
    pageAnim: ''
  },
  observers: {
    show(show) {
      if (show) this.reset();
      else this.clearTimer();
    },
    pages(pages) {
      if (pages && pages.length) {
        this.setData({ currentPage: pages[this.data.page] || pages[0] });
      }
    }
  },
  lifetimes: {
    detached() {
      this.clearTimer();
    }
  },
  methods: {
    reset() {
      this.clearTimer();
      const pages = this.data.pages || [];
      this.setData({
        phase: 'closed',
        page: 0,
        currentPage: pages[0] || null,
        pageAnim: ''
      });
    },
    clearTimer() {
      if (this.openTimer) {
        clearTimeout(this.openTimer);
        this.openTimer = null;
      }
      if (this.animTimer) {
        clearTimeout(this.animTimer);
        this.animTimer = null;
      }
    },
    onOpen() {
      if (this.data.phase !== 'closed') return;
      this.setData({ phase: 'opening' });
      this.openTimer = setTimeout(() => {
        this.openTimer = null;
        const pages = this.data.pages || [];
        this.setData({
          phase: 'reading',
          page: 0,
          currentPage: pages[0] || null,
          pageAnim: ''
        });
      }, 820);
    },
    onTouchStart(e) {
      if (this.data.phase !== 'reading') return;
      const touch = e.touches && e.touches[0];
      if (!touch) return;
      this.touchStartX = touch.clientX;
      this.touchStartY = touch.clientY;
    },
    onTouchEnd(e) {
      if (this.data.phase !== 'reading' || this.touchStartX === undefined) return;
      const touch = e.changedTouches && e.changedTouches[0];
      if (!touch) return;
      const dx = touch.clientX - this.touchStartX;
      const dy = touch.clientY - this.touchStartY;
      this.touchStartX = undefined;
      this.touchStartY = undefined;
      if (Math.abs(dx) < 48 || Math.abs(dx) <= Math.abs(dy)) return;
      const pages = this.data.pages || [];
      if (dx < 0 && this.data.page < pages.length - 1) {
        this.turnPage(this.data.page + 1, 'from-right');
      } else if (dx > 0 && this.data.page > 0) {
        this.turnPage(this.data.page - 1, 'from-left');
      }
    },
    turnPage(page, direction) {
      const pages = this.data.pages || [];
      if (!pages[page]) return;
      this.setData({ page, currentPage: pages[page], pageAnim: direction });
      if (this.animTimer) clearTimeout(this.animTimer);
      this.animTimer = setTimeout(() => {
        this.animTimer = null;
        this.setData({ pageAnim: '' });
      }, 260);
    },
    onClose() {
      if (this.data.dismissing) return;
      this.clearTimer();
      this.triggerEvent('close');
    },
    onDismiss() {
      if (this.data.dismissing) return;
      this.triggerEvent('dismiss');
    },
    noop() {}
  }
});
