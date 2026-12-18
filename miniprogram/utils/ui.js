let loadingCount = 0;

function toast(title, options = {}) {
  if (!title) return;
  wx.showToast({
    title: String(title),
    icon: options.icon || 'none',
    duration: options.duration || 2000,
    mask: !!options.mask
  });
}

function loading(title) {
  loadingCount += 1;
  wx.showLoading({ title: title || '加载中', mask: true });
}

function hideLoading() {
  loadingCount = Math.max(0, loadingCount - 1);
  if (loadingCount === 0) wx.hideLoading();
}

function confirm(options = {}) {
  return new Promise((resolve) => {
    wx.showModal({
      title: options.title || '提示',
      content: options.content || '',
      showCancel: options.showCancel !== false,
      cancelText: options.cancelText || '取消',
      confirmText: options.confirmText || '确定',
      confirmColor: options.confirmColor || '#FF6A1A',
      cancelColor: options.cancelColor || '#8C8880',
      success: (res) => resolve(!!res.confirm),
      fail: () => resolve(false)
    });
  });
}

function call(phone) {
  if (!phone) {
    toast('暂无联系电话');
    return;
  }
  wx.makePhoneCall({ phoneNumber: String(phone), fail: () => {} });
}

function copy(text, tip) {
  if (!text) return;
  wx.setClipboardData({
    data: String(text),
    success: () => toast(tip || '已复制', { icon: 'none' })
  });
}

function openLocation(store) {
  if (!store || !store.latitude || !store.longitude) {
    toast('门店地址完善中，请直接联系门店');
    return;
  }
  wx.openLocation({
    latitude: Number(store.latitude),
    longitude: Number(store.longitude),
    name: store.addressName || store.name || '门店',
    address: store.addressDetail || '',
    scale: 17,
    fail: () => toast('打开地图失败，请稍后重试')
  });
}

function vibrate() {
  try {
    wx.vibrateShort({ type: 'light' });
  } catch (e) {}
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = { toast, loading, hideLoading, confirm, call, copy, openLocation, vibrate, sleep };
