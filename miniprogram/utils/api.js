const config = require('../config');
const format = require('./format');

const TOAST_ERROR = {
  UNAUTHORIZED: '登录已过期，请重新登录',
  FORBIDDEN: '没有操作权限',
  NETWORK: '网络连接失败，请检查网络后重试',
  TIMEOUT: '请求超时，请稍后重试'
};

let toastLocked = false;
let salesLoginPromise = null;

function app() {
  return getApp();
}

function currentToken(as) {
  const a = app();
  if (as === 'staff') return a.globalData.staffToken;
  return a.globalData.token;
}

function notify(message) {
  if (!message || toastLocked) return;
  toastLocked = true;
  setTimeout(() => {
    toastLocked = false;
  }, 800);
  wx.showToast({ title: message, icon: 'none', duration: 2200 });
}

function makeError(code, message, status) {
  const err = new Error(message || '请求失败');
  err.code = code || 'UNKNOWN';
  err.status = status || 0;
  return err;
}

/**
 * 底层请求。
 * opts: { method, data, as:'user'|'staff'|'auto', auth:bool, silent:bool, loading:bool|string, timeout }
 *
 * USE_CALL_CONTAINER=true 时走 wx.cloud.callContainer：
 * - 不需要公众平台配置 request/downloadFile 合法域名；
 * - 销售登录使用 /api/auth/sales-wx，由微信网关注入 openid；
 * - 图片由媒体工具通过 callContainer 拉取 base64 写成本地临时文件。
 */
function request(path, opts = {}) {
  const {
    method = 'GET',
    data = null,
    as = 'auto',
    auth = true,
    silent = false,
    loading = false,
    timeout = 15000,
    headers = {},
    bearerToken = ''
  } = opts;

  if (loading) {
    wx.showLoading({ title: typeof loading === 'string' ? loading : '加载中', mask: true });
  }

  return new Promise((resolve, reject) => {
    const header = Object.assign({ 'content-type': 'application/json' }, headers);
    const token = auth ? bearerToken || currentToken(as) : '';
    if (token) header.Authorization = 'Bearer ' + token;

    const finish = (res) => {
      if (loading) wx.hideLoading();
      let body = res.data;
      if (typeof body === 'string') {
        try {
          body = JSON.parse(body);
        } catch (e) {
          body = {};
        }
      }
      body = body || {};
      if (res.statusCode >= 200 && res.statusCode < 300 && body.ok) {
        resolve(body.data);
        return;
      }
      const code = (body.error && body.error.code) || 'HTTP_' + res.statusCode;
      const message = (body.error && body.error.message) || TOAST_ERROR[code] || '请求失败，请稍后重试';
      const isSalesLogin = path === '/api/auth/sales-wx';

      // 登录态过期：清除本地会话，由页面引导用户手动重新登录
      if (res.statusCode === 401 && auth && as !== 'staff' && !isSalesLogin) {
        const a = app();
        a.setToken('');
        a.setUser(null);
        if (!silent) notify('登录已过期，请重新登录');
        reject(makeError('UNAUTHORIZED', '登录已过期，请重新登录', 401));
        return;
      }
      if (res.statusCode === 401 && as === 'staff') {
        const a = app();
        a.setStaff('', null);
        if (!silent) notify('登录已过期，请重新登录商家端');
        reject(makeError('UNAUTHORIZED', '登录已过期，请重新登录商家端', 401));
        return;
      }
      if (!silent) notify(message);
      reject(makeError(code, message, res.statusCode));
    };

    const fail = (err) => {
      if (loading) wx.hideLoading();
      const isTimeout = err && /timeout/i.test(err.errMsg || '');
      const message = isTimeout ? TOAST_ERROR.TIMEOUT : TOAST_ERROR.NETWORK;
      if (!silent) notify(message);
      reject(makeError(isTimeout ? 'TIMEOUT' : 'NETWORK', message));
    };

    if (config.USE_CALL_CONTAINER) {
      if (!wx.cloud || !wx.cloud.callContainer) {
        fail({ errMsg: 'cloud.callContainer unavailable' });
        return;
      }
      wx.cloud.callContainer({
        config: { env: config.CLOUD_ENV_ID },
        path,
        method: method.toUpperCase(),
        data: data === null ? undefined : data,
        header: Object.assign({ 'X-WX-SERVICE': config.CLOUD_SERVICE }, header),
        success: finish,
        fail
      });
      return;
    }

    wx.request({
      url: config.API_ORIGIN + path,
      method: method.toUpperCase(),
      data: data === null ? undefined : data,
      header,
      timeout,
      success: finish,
      fail
    });
  });
}

function get(path, params, opts = {}) {
  let url = path;
  if (params && Object.keys(params).length) {
    const qs = Object.keys(params)
      .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
      .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(params[k]))
      .join('&');
    if (qs) url += (url.includes('?') ? '&' : '?') + qs;
  }
  return request(url, Object.assign({}, opts, { method: 'GET' }));
}

function post(path, data, opts = {}) {
  return request(path, Object.assign({}, opts, { method: 'POST', data }));
}

function patch(path, data, opts = {}) {
  return request(path, Object.assign({}, opts, { method: 'PATCH', data }));
}

function put(path, data, opts = {}) {
  return request(path, Object.assign({}, opts, { method: 'PUT', data }));
}

function del(path, data, opts = {}) {
  return request(path, Object.assign({}, opts, { method: 'DELETE', data }));
}

/** 销售微信一键登录：callContainer 网关注入 openid，后端自动创建账号。 */
function ensureSalesLogin(force) {
  const a = app();
  if (force) {
    a.setToken('');
    a.setUser(null);
  }
  if (a.globalData.token && a.globalData.user) return Promise.resolve(a.globalData.user);
  if (salesLoginPromise) return salesLoginPromise;
  salesLoginPromise = request('/api/auth/sales-wx', {
    method: 'POST',
    data: {},
    auth: false,
    silent: true,
    headers: config.USE_CALL_CONTAINER ? {} : { 'x-wx-openid': 'local-sales-openid-001' }
  })
    .then((data) => {
      a.setToken(data.token);
      a.setUser(data.user);
      return data.user;
    })
    .finally(() => {
      salesLoginPromise = null;
    });
  return salesLoginPromise;
}

function fileInfo(filePath) {
  return new Promise((resolve) => {
    wx.getFileSystemManager().getFileInfo({
      filePath,
      success: (res) => resolve(res),
      fail: () => resolve({ size: 0 })
    });
  });
}

function readAsArrayBuffer(filePath) {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().readFile({
      filePath,
      success: (res) => resolve(res.data),
      fail: () => reject(makeError('READ_FILE', '读取图片失败，请重试'))
    });
  });
}

function imageSize(filePath) {
  return new Promise((resolve) => {
    wx.getImageInfo({
      src: filePath,
      success: (res) => resolve({ width: res.width, height: res.height }),
      fail: () => resolve({ width: null, height: null })
    });
  });
}

function mimeOfBuffer(buffer) {
  const bytes = new Uint8Array(buffer.slice(0, 12));
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return 'image/jpeg';
}

/**
 * 上传本地图片，返回 {id,url,width,height}。
 * callContainer 文本请求上限 100KiB，图片不走请求体；
 * 生产环境先传云对象存储，再把临时地址交给后端落库；本地开发走 raw 二进制接口。
 */
async function uploadImage(filePath, opts = {}) {
  const info = await fileInfo(filePath);
  if (info.size && info.size > 20 * 1024 * 1024) {
    const err = makeError('TOO_LARGE', '图片超过 20MB，请选择更小的原图');
    notify(err.message);
    throw err;
  }
  const [buffer, size] = await Promise.all([readAsArrayBuffer(filePath), imageSize(filePath)]);
  const mime = mimeOfBuffer(buffer);
  const as = opts.as === 'staff' ? 'staff' : 'sales';
  try {
    if (config.USE_CALL_CONTAINER) {
      return await uploadViaCloud(filePath, mime, size, as, opts);
    }
    return await uploadViaRaw(buffer, mime, size, as, opts);
  } catch (e) {
    if (!opts.silent) notify(e.message || '图片上传失败，请重试');
    throw e;
  }
}

function cloudUpload(filePath, cloudPath) {
  return new Promise((resolve, reject) => {
    if (!wx.cloud || typeof wx.cloud.uploadFile !== 'function') {
      reject(makeError('CLOUD_UNAVAILABLE', '云存储不可用，请检查小程序配置'));
      return;
    }
    wx.cloud.uploadFile({
      cloudPath,
      filePath,
      success: (res) => resolve(res.fileID),
      fail: (err) => reject(makeError('CLOUD_UPLOAD', (err && err.errMsg) || '图片上传失败，请重试'))
    });
  });
}

function cloudTempUrl(fileID) {
  return new Promise((resolve, reject) => {
    wx.cloud.getTempFileURL({
      fileList: [fileID],
      success: (res) => {
        const item = res && res.fileList && res.fileList[0];
        if (!item || !item.tempFileURL) {
          reject(makeError('CLOUD_URL', '图片地址获取失败，请重试'));
          return;
        }
        resolve(item.tempFileURL);
      },
      fail: (err) => reject(makeError('CLOUD_URL', (err && err.errMsg) || '图片地址获取失败，请重试'))
    });
  });
}

function cloudDelete(fileID) {
  try {
    if (wx.cloud && typeof wx.cloud.deleteFile === 'function') {
      wx.cloud.deleteFile({ fileList: [fileID], fail: () => {} });
    }
  } catch (e) {}
}

async function uploadViaCloud(filePath, mime, size, as, opts) {
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const cloudPath = `rich-millet/uploads/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
  const fileID = await cloudUpload(filePath, cloudPath);
  let tempUrl = '';
  let saved = false;
  try {
    tempUrl = await cloudTempUrl(fileID);
    const result = await request(
      as === 'staff' ? '/api/admin/media/from-url' : '/api/sales/media/from-url',
      {
        method: 'POST',
        data: {
          url: tempUrl,
          fileId: fileID,
          mime,
          width: size.width,
          height: size.height
        },
        as,
        silent: opts.silent,
        loading: false,
        timeout: 15000
      }
    );
    saved = true;
    return result;
  } finally {
    // 后端已保存 cloud_file_id 后，云文件必须保留给客户端下载原图。
    if (!saved) cloudDelete(fileID);
  }
}

function uploadViaRaw(buffer, mime, size, as, opts) {
  const query = [
    'mime=' + encodeURIComponent(mime),
    size.width ? 'width=' + encodeURIComponent(size.width) : '',
    size.height ? 'height=' + encodeURIComponent(size.height) : ''
  ]
    .filter(Boolean)
    .join('&');
  const path = (as === 'staff' ? '/api/admin/media/raw?' : '/api/sales/media/raw?') + query;
  return request(path, {
    method: 'POST',
    data: buffer,
    as,
    silent: opts.silent,
    loading: false,
    headers: { 'content-type': mime },
    timeout: 15000
  });
}

module.exports = {
  request,
  get,
  post,
  patch,
  put,
  del,
  uploadImage,
  ensureSalesLogin,
  notify,
  makeError,
  format
};
