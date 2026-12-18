export const NOTICE_VERSION = 'xiaomi-owner-benefit-2026-11-v1';

/**
 * 销售登录后展示的信件内容。
 * 4 页信纸；segments 中 strong=true 的片段在客户端加粗。
 */
export const NOTICE_PAGES = [
  {
    key: 'page-1',
    blocks: [
      {
        key: 'p1-1',
        type: 'p',
        segments: [{ text: '尊敬的小米车主：' }],
      },
      {
        key: 'p1-2',
        type: 'p',
        segments: [
          {
            text: '感谢您选择我们的服务。新车交付后的前三个月，是漆面与内饰最需要呵护的阶段。我们注意到，车主普遍关注四类问题：',
          },
          {
            text: '洗护成本、前挡与侧挡的防晒隔热、脚垫的安全与贴合、车漆的防护必要性与成本。',
            strong: true,
          },
        ],
      },
      {
        key: 'p1-3',
        type: 'p',
        segments: [{ text: '为此，我们面向小米车主推出专属权益方案，内容如下：' }],
      },
    ],
  },
  {
    key: 'page-2',
    blocks: [
      {
        key: 'p2-1',
        type: 'p',
        segments: [
          { text: '一、洗护权益', strong: true },
          { text: '  提供洗护卡 ' },
          { text: '5 次', strong: true },
          { text: '，用于日常清洁与养护。' },
        ],
      },
      {
        key: 'p2-2',
        type: 'p',
        segments: [
          { text: '二、窗膜权益', strong: true },
          { text: '  正副驾驶侧挡窗膜免费升级为 ' },
          { text: '强生 N20', strong: true },
          { text: '，产品为' },
          { text: '国际品牌、正规授权，非无标产品', strong: true },
          { text: '。前挡如需同步施工，' },
          { text: '按小米车主专属价格执行', strong: true },
          { text: '。' },
        ],
      },
    ],
  },
  {
    key: 'page-3',
    blocks: [
      {
        key: 'p3-1',
        type: 'p',
        segments: [
          { text: '三、脚垫权益', strong: true },
          { text: '  提供定制脚垫，并设两种方案，供车主按实际需求选择：' },
        ],
      },
      {
        key: 'p3-2',
        type: 'bullet',
        segments: [
          { text: '选用 ' },
          { text: 'TPE 材质', strong: true },
          { text: '，享 ' },
          { text: '200 元减免', strong: true },
          { text: '，易清洁、耐磨损、便于日常打理；' },
        ],
      },
      {
        key: 'p3-3',
        type: 'bullet',
        segments: [
          { text: '选用 威威、车绒宝、鑫宏宝任一品牌，享 ' },
          { text: '七折优惠', strong: true },
          { text: '。上述品牌均为成熟品牌，折扣为实价让利，不存在先提价后打折的情形。' },
        ],
      },
      {
        key: 'p3-4',
        type: 'p',
        segments: [
          { text: '四、车衣权益', strong: true },
          { text: '  提供全品牌 ' },
          { text: '500 元优惠券', strong: true },
          { text: '，不限品牌、不绑定合作方，车主可自主选择。' },
        ],
      },
    ],
  },
  {
    key: 'page-4',
    blocks: [
      {
        key: 'p4-1',
        type: 'p',
        segments: [
          { text: '我们的三项承诺：', strong: true },
          {
            text: '一、价格公开：进店前明确报价，施工过程中不产生未告知费用；二、尊重选择：不推销升级项目，车主未选择增项，服务标准不变；三、施工质保：施工质量提供明确质保，售后问题有专人负责。',
          },
        ],
      },
      {
        key: 'p4-2',
        type: 'p',
        segments: [
          { text: '如您需要进一步了解，可私信告知车型，我们将为您出具一份' },
          { text: '针对该车型的权益清单与报价', strong: true },
          { text: '。暂不施工的车主，也欢迎到店了解产品与工艺后再作决定。' },
          { text: '本方案价格对外一致，不因人而异。', strong: true },
        ],
      },
    ],
  },
];
