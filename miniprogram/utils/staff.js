const api = require('./api');

function app() {
  return getApp();
}

function isLoggedIn() {
  const a = app();
  return !!(a.globalData.staffToken && a.globalData.staff);
}

function getStaff() {
  return app().globalData.staff || null;
}

function login(phone, password) {
  return api
    .post('/api/staff/login', { phone, password }, { auth: false, as: 'staff', silent: true })
    .then((data) => {
      app().setStaff(data.token, data.staff);
      return data.staff;
    });
}

function logout(options = {}) {
  const a = app();
  const token = a.globalData.staffToken;
  a.setStaff('', null);
  // 通知服务端让旧 token 立即失效；失败不影响本地退出
  if (token) {
    api.post('/api/staff/logout', {}, { as: 'staff', silent: true, bearerToken: token }).catch(() => {});
  }
  if (options.redirect !== false) {
    wx.reLaunch({ url: '/packageMerchant/pages/login/index' });
  }
}

/** 商家端页面 onShow 守卫：未登录则跳登录页，返回是否已登录 */
function guard() {
  if (isLoggedIn()) return true;
  wx.reLaunch({ url: '/packageMerchant/pages/login/index' });
  return false;
}

function me() {
  return api.get('/api/staff/me', {}, { as: 'staff', silent: true }).then((data) => {
    if (data && data.staff) app().setStaff(app().globalData.staffToken, data.staff);
    return data.staff;
  });
}

function changePassword(oldPassword, newPassword) {
  return api
    .post('/api/staff/password', { oldPassword, newPassword }, { as: 'staff', silent: true })
    .then((data) => {
      app().setStaff(data.token, data.staff);
      return data;
    });
}

/** 商家端请求快捷方式 */
function get(path, params, opts = {}) {
  return api.get(path, params, Object.assign({ as: 'staff' }, opts));
}
function post(path, data, opts = {}) {
  return api.post(path, data, Object.assign({ as: 'staff' }, opts));
}
function patch(path, data, opts = {}) {
  return api.patch(path, data, Object.assign({ as: 'staff' }, opts));
}
function put(path, data, opts = {}) {
  return api.put(path, data, Object.assign({ as: 'staff' }, opts));
}
function del(path, data, opts = {}) {
  return api.del(path, data, Object.assign({ as: 'staff' }, opts));
}

module.exports = { login, logout, guard, isLoggedIn, getStaff, me, changePassword, get, post, patch, put, del };
