const config = require('../config');
const api = require('./api');

const MEDIA_RE = /\/media\/([0-9a-f]{32})(?:\.[a-z0-9]+)?/i;
const cache = new Map();

function isBackendMedia(url) {
  return !!MEDIA_RE.exec(String(url || ''));
}

function mediaId(url) {
  const m = MEDIA_RE.exec(String(url || ''));
  return m ? m[1].toLowerCase() : '';
}

function extOf(url, fallback) {
  const m = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(String(url || '').split('/').pop() || '');
  const ext = m ? m[1].toLowerCase() : '';
  if (ext === 'jpeg') return 'jpg';
  if (ext === 'jpg' || ext === 'png' || ext === 'webp') return ext;
  return fallback || 'jpg';
}

function exists(filePath) {
  try {
    wx.getFileSystemManager().accessSync(filePath);
    return true;
  } catch (e) {
    return false;
  }
}

function writeBase64(filePath, base64) {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().writeFile({
      filePath,
      data: base64,
      encoding: 'base64',
      success: () => resolve(filePath),
      fail: reject
    });
  });
}

/**
 * 将后端 /media/:id 图片解析成可直接给 <image>、wx.previewImage 使用的本地文件路径。
 * 本地开发或非云托管模式直接返回原 URL。
 */
function resolve(url) {
  const raw = String(url || '');
  if (!raw) return Promise.resolve('');
  if (!config.USE_CALL_CONTAINER || !isBackendMedia(raw)) return Promise.resolve(raw);

  const id = mediaId(raw);
  if (!id) return Promise.resolve(raw);
  if (cache.has(raw)) return cache.get(raw);

  const filePath = `${wx.env.USER_DATA_PATH}/rm-media-${id}.${extOf(raw)}`;
  if (exists(filePath)) {
    const hit = Promise.resolve(filePath);
    cache.set(raw, hit);
    return hit;
  }

  const task = fetchCloudFile(id)
    .catch(() => fetchFullImage(id, raw))
    .catch(() => fetchChunkedImage(id, raw))
    .catch(() => raw);
  cache.set(raw, task);
  return task;
}

function fetchCloudFile(id) {
  return api
    .get(`/api/media/${id}/cloud-file`, null, { auth: false, silent: true, timeout: 10000 })
    .then((data) => {
      const fileID = data && data.cloudFileId;
      if (!fileID) throw new Error('没有云文件');
      return new Promise((resolve, reject) => {
        wx.cloud.downloadFile({
          fileID,
          success: (res) => resolve(res.tempFilePath),
          fail: reject
        });
      });
    });
}

function fetchFullImage(id, raw) {
  return api
    .get(`/api/media/${id}/base64`, null, { auth: false, silent: true, timeout: 30000 })
    .then((data) => {
      if (!data || !data.data) throw new Error('图片数据为空');
      const ext = data.mime === 'image/png' ? 'png' : data.mime === 'image/webp' ? 'webp' : 'jpg';
      const path = `${wx.env.USER_DATA_PATH}/rm-media-${id}.${ext}`;
      return writeBase64(path, data.data).then(() => path);
    });
}

/**
 * 仅当完整图片返回失败（通常是大图超过 callContainer 返回包限制）时，
 * 才按 255KB 分块拉取；小图仍然走上面的单次完整请求。
 */
function fetchChunkedImage(id, raw) {
  return fetchChunks(id).then(({ chunks, mime }) => {
    if (!chunks.length) throw new Error('图片数据为空');
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const path = `${wx.env.USER_DATA_PATH}/rm-media-${id}.${ext}`;
    return writeBase64(path, chunks.join('')).then(() => path);
  });
}

async function fetchChunks(id) {
  const CHUNK = 255 * 1024;
  let offset = 0;
  let mime = 'image/jpeg';
  const chunks = [];
  for (let i = 0; i < 64; i += 1) {
    let data = null;
    try {
      data = await api.post(
        `/api/media/${id}/base64`,
        { offset, limit: CHUNK },
        { auth: false, silent: true, timeout: 20000 },
      );
    } catch (e) {
      // 兼容尚未部署 POST 分块接口的旧后端。
      data = await api.get(
        `/api/media/${id}/base64`,
        { offset, limit: CHUNK },
        { auth: false, silent: true, timeout: 20000 },
      );
    }
    if (!data || !data.data) throw new Error('图片数据为空');
    if (data.mime) mime = data.mime;
    chunks.push(data.data);
    const size = Number(data.size || 0);
    const next = Number(data.nextOffset);
    if (!Number.isFinite(next) || next <= offset || (size > 0 && next >= size)) break;
    offset = next;
  }
  return { chunks, mime };
}

/** 清理当前页面可预见的缓存（不强制，文件很小） */
function clearMemoryCache() {
  cache.clear();
}

module.exports = {
  isBackendMedia,
  mediaId,
  resolve,
  clearMemoryCache
};
