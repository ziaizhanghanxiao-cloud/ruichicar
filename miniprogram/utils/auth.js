const api = require('./api');
const store = require('./store');

function app() {
  return getApp();
}

function current() {
  return app().globalData.user || null;
}

function isLoggedIn() {
  return app().isLoggedIn();
}

/** 销售首次微信登录自动创建账号；失败不弹 toast（静默由页面处理） */
function login(options = {}) {
  const { silent = false } = options;
  if (!silent) wx.showLoading({ title: '登录中', mask: true });
  return api
    .ensureSalesLogin(true)
    .then((user) => {
      applyUser(user);
      if (!silent) wx.hideLoading();
      return user;
    })
    .catch((err) => {
      if (!silent) {
        wx.hideLoading();
        api.notify((err && err.message) || '登录失败，请重试');
      }
      throw err;
    });
}

function applyUser(user) {
  if (!user) return null;
  app().setUser(user);
  if (user.vehicle && user.vehicle.modelId) {
    store.setVehicle({
      brandId: user.vehicle.brandId,
      modelId: user.vehicle.modelId,
      brandName: user.vehicle.brandName,
      modelName: user.vehicle.modelName,
      description: user.vehicle.description || ''
    });
  }
  return user;
}

function refreshMe() {
  return api.get('/api/sales/me', {}, { silent: true }).then((data) => {
    applyUser(data.user);
    return data.user;
  });
}

function updateProfile(patch, options = {}) {
  return api
    .patch('/api/sales/me', patch, {
      silent: true,
      loading: options.loading || false
    })
    .then((data) => applyUser(data.user));
}

function updateStore(storeName) {
  return api
    .patch('/api/sales/store', { storeName }, { silent: true, loading: '保存中' })
    .then((data) => applyUser(data.user));
}

function logout() {
  return api
    .post('/api/sales/logout', {}, { silent: true })
    .catch(() => {})
    .then(() => {
      app().setToken('');
      app().setUser(null);
    });
}

function deleteAccount() {
  return api.post('/api/sales/delete', {}, { silent: true }).then(() => {
    app().setToken('');
    app().setUser(null);
    store.setVehicle(null);
  });
}

function coupons() {
  return api.get('/api/sales/coupons', {}, { silent: true }).then((data) => data.items || []);
}

function applicableCoupons(productId) {
  // 未登录时不自动创建账号，也不展示优惠；由用户主动登录后再查看
  if (!isLoggedIn()) return Promise.resolve([]);
  return api
    .get('/api/sales/coupons/applicable', { productId }, { silent: true })
    .then((data) => data.items || [])
    .catch(() => []);
}

module.exports = {
  login,
  current,
  isLoggedIn,
  refreshMe,
  updateProfile,
  updateStore,
  logout,
  deleteAccount,
  coupons,
  applicableCoupons
};
