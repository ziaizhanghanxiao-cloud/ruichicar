const config = require('./config');

App({
  globalData: {
    // 系统信息
    statusBarHeight: 20,
    navBarHeight: 44,
    menuRight: 10,
    menuBottom: 56,
    windowWidth: 375,
    windowHeight: 667,
    safeBottom: 0,
    // 销售账号会话（微信一键登录自动创建）
    token: '',
    user: null,
    // 商家内容管理会话（仅店长/管理员）
    staffToken: '',
    staff: null,
    // 运行时
    bootstrap: null,
    bootstrapAt: 0
  },

  onLaunch() {
    this.initCloud();
    this.initSystem();
    this.restoreSession();
    this.restoreStaffSession();
  },

  initCloud() {
    if (!config.USE_CALL_CONTAINER) return;
    try {
      if (wx.cloud && wx.cloud.init) {
        wx.cloud.init({ env: config.CLOUD_ENV_ID, traceUser: false });
      }
    } catch (e) {
      console.error('[cloud] init failed', e);
    }
  },

  initSystem() {
    let win = {};
    let menu = null;
    let safeArea = null;
    try {
      win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      menu = wx.getMenuButtonBoundingClientRect ? wx.getMenuButtonBoundingClientRect() : null;
      safeArea = win.safeArea || null;
    } catch (e) {
      win = wx.getSystemInfoSync();
    }
    const statusBarHeight = win.statusBarHeight || 20;
    const windowWidth = win.windowWidth || 375;
    const windowHeight = win.windowHeight || 667;
    let navBarHeight = 44;
    let menuRight = 10;
    let menuBottom = statusBarHeight + 44;
    if (menu && menu.height) {
      navBarHeight = (menu.top - statusBarHeight) * 2 + menu.height;
      menuRight = windowWidth - menu.left + 8;
      menuBottom = menu.bottom;
    }
    const safeBottom = safeArea ? Math.max(0, windowHeight - safeArea.bottom) : 0;
    Object.assign(this.globalData, {
      statusBarHeight,
      navBarHeight,
      menuRight,
      menuBottom,
      windowWidth,
      windowHeight,
      safeBottom
    });
  },

  restoreSession() {
    try {
      this.globalData.token = wx.getStorageSync('rm_token') || '';
      this.globalData.user = wx.getStorageSync('rm_user') || null;
    } catch (e) {}
  },

  setUser(user) {
    this.globalData.user = user || null;
    try {
      if (user) wx.setStorageSync('rm_user', user);
      else wx.removeStorageSync('rm_user');
    } catch (e) {}
  },

  setToken(token) {
    this.globalData.token = token || '';
    try {
      if (token) wx.setStorageSync('rm_token', token);
      else wx.removeStorageSync('rm_token');
    } catch (e) {}
  },

  isLoggedIn() {
    return !!(this.globalData.token && this.globalData.user);
  },

  restoreStaffSession() {
    try {
      this.globalData.staffToken = wx.getStorageSync('rm_staff_token') || '';
      this.globalData.staff = wx.getStorageSync('rm_staff') || null;
    } catch (e) {}
  },

  setStaff(token, staff) {
    this.globalData.staffToken = token || '';
    this.globalData.staff = staff || null;
    try {
      if (token) wx.setStorageSync('rm_staff_token', token);
      else wx.removeStorageSync('rm_staff_token');
      if (staff) wx.setStorageSync('rm_staff', staff);
      else wx.removeStorageSync('rm_staff');
    } catch (e) {}
  }
});
