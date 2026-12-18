/**
 * 全局配置：云托管 CallContainer / 本地开发。
 *
 * 云托管模式（FORCE_PROD=true 或体验版/正式版）：
 *   所有 API 走 wx.cloud.callContainer，不需要公众平台 request 合法域名；
 *   图片通过 /api/media/:id/base64 拉取并写成本地临时文件。
 *
 * 本地开发（FORCE_PROD=false 且 develop）：
 *   走 wx.request + 127.0.0.1 / 局域网 IP。
 *
 * 不要再把云托管默认域名填到公众平台合法域名，默认域名只用于测试。
 */
const PROD_ORIGIN = 'https://rich-millet-api-348785-13-1533905085.sh.run.tcloudbase.com';
// 云托管 CallContainer：不需要公众平台配置 request/downloadFile 合法域名。
const CLOUD_ENV_ID = 'prod-d5gf3gab52eb2d93f';
const CLOUD_SERVICE = 'rich-millet-api';
// 开发者工具用 127.0.0.1；真机调试用电脑局域网 IP（手机与电脑同一 Wi-Fi，换网络后需同步修改）。
const LOCAL_ORIGIN = 'http://127.0.0.1:8787';
const LAN_ORIGIN = 'http://192.168.0.103:8787';
const FORCE_PROD = true;

let envVersion = 'develop';
let platform = '';
try {
  envVersion = wx.getAccountInfoSync().miniProgram.envVersion || 'develop';
  platform = wx.getSystemInfoSync().platform || '';
} catch (e) {}

const devOrigin = platform === 'devtools' ? LOCAL_ORIGIN : LAN_ORIGIN;
const API_ORIGIN = FORCE_PROD ? PROD_ORIGIN : (envVersion === 'develop' ? devOrigin : PROD_ORIGIN);
// 云托管模式：开发工具强制云托管、体验版、正式版；本地开发仍走 wx.request。
const USE_CALL_CONTAINER = FORCE_PROD || envVersion !== 'develop';

module.exports = {
  API_ORIGIN,
  PROD_ORIGIN,
  CLOUD_ENV_ID,
  CLOUD_SERVICE,
  USE_CALL_CONTAINER,
  LOCAL_ORIGIN,
  LAN_ORIGIN,
  FORCE_PROD,
  ENV_VERSION: envVersion,
  APP_NAME: 'RICH Millet'
};

