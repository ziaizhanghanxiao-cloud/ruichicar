const api = require('./api');

const BOOTSTRAP_KEY = 'rm_bootstrap';
const BOOTSTRAP_AT_KEY = 'rm_bootstrap_at';
const VEHICLE_KEY = 'rm_vehicle';
const CACHE_MS = 60 * 1000;

let memoryBootstrap = null;
let bootstrapPromise = null;

function read(key, fallback) {
  try {
    const v = wx.getStorageSync(key);
    return v === '' || v === undefined || v === null ? fallback : v;
  } catch (e) {
    return fallback;
  }
}

function write(key, value) {
  try {
    wx.setStorageSync(key, value);
  } catch (e) {}
}

function clearBootstrap() {
  memoryBootstrap = null;
  try {
    wx.removeStorageSync(BOOTSTRAP_KEY);
    wx.removeStorageSync(BOOTSTRAP_AT_KEY);
  } catch (e) {}
}

/**
 * 首页聚合数据（60 秒缓存）。
 * 返回 Promise<bootstrap>
 */
function getBootstrap(force) {
  const now = Date.now();
  if (!force && memoryBootstrap && now - memoryBootstrap.at < CACHE_MS) {
    return Promise.resolve(memoryBootstrap.data);
  }
  if (!force) {
    const cached = read(BOOTSTRAP_KEY, null);
    const at = Number(read(BOOTSTRAP_AT_KEY, 0)) || 0;
    if (cached && at && now - at < CACHE_MS) {
      memoryBootstrap = { data: cached, at };
      return Promise.resolve(cached);
    }
  }
  if (bootstrapPromise) return bootstrapPromise;
  bootstrapPromise = api
    .get('/api/bootstrap', {}, { silent: true })
    .then((data) => {
      const at = Date.now();
      memoryBootstrap = { data, at };
      write(BOOTSTRAP_KEY, data);
      write(BOOTSTRAP_AT_KEY, at);
      return data;
    })
    .finally(() => {
      bootstrapPromise = null;
    });
  return bootstrapPromise;
}

/** 当前选中的车型 {brandId,modelId,brandName,modelName,description}，只保存在本机 */
function getVehicle() {
  const v = read(VEHICLE_KEY, null);
  if (!v || !v.modelId) return null;
  return v;
}

function setVehicle(vehicle) {
  if (!vehicle) {
    try {
      wx.removeStorageSync(VEHICLE_KEY);
    } catch (e) {}
    return null;
  }
  const payload = {
    brandId: vehicle.brandId,
    modelId: vehicle.modelId,
    brandName: vehicle.brandName || '',
    modelName: vehicle.modelName || '',
    description: vehicle.description || ''
  };
  write(VEHICLE_KEY, payload);
  return payload;
}

module.exports = {
  getBootstrap,
  clearBootstrap,
  getVehicle,
  setVehicle
};
