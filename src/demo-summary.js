// 仅用于最小骨架演示的本地假数据；不读取真实页面、不联网、不落盘。
window.DEMO_SUMMARY = {
  source: {
    title: '员工差旅报销管理办法 - 制度库',
    url: '127.0.0.1:8000/test-pages/01-noise-filter.html',
    time: '20:14'
  },
  topic: '员工差旅报销管理办法',
  keyPoints: [
    { text: '不得使用大额现金垫付，禁止拆分报销单。', constraint: true },
    { text: '本制度适用于全体正式员工，外包人员参照执行。', constraint: false },
    { text: '一线城市住宿每晚上限 600 元，其他城市每晚上限 400 元。', constraint: false }
  ],
  keyPointsExtra: '另有 3 条要点，请查看原文',
  numbers: [
    { text: '发布日期：2026-11-02　生效日期：2026-12-01', constraint: false },
    { text: '为规范出差费用报销，自 2026-12-01 起执行以下标准。', constraint: false },
    { text: '员工应在出差结束后 15 个工作日内提交报销单，逾期需说明原因。', constraint: false },
    { text: '市内交通每次上限 80 元，需附行程单。', constraint: false },
    { text: '一线城市住宿每晚上限 600 元，其他城市每晚上限 400 元。', constraint: false },
    { text: '出差补贴按自然日计算，每日 120 元。', constraint: false }
  ],
  numbersExtra: '另有 1 条相关要求，请查看原文',
  nextSteps: [
    { text: '员工应在出差结束后 15 个工作日内提交报销单，逾期需说明原因。', constraint: false },
    { text: '市内交通每次上限 80 元，需附行程单。', constraint: false },
    { text: '电子发票可直接上传，无需提交纸质发票。', constraint: false }
  ],
  nextStepsExtra: '另有 1 条相关要求，请查看原文'
};

window.buildDemoCopyText = function buildDemoCopyText(summary) {
  const lines = [summary.source.title, summary.source.url, '', '页面主题', summary.topic, ''];
  const sections = [
    ['关键要点', summary.keyPoints, summary.keyPointsExtra],
    ['数字与时间', summary.numbers, summary.numbersExtra],
    ['下一步', summary.nextSteps, summary.nextStepsExtra]
  ];
  for (const [title, items, extra] of sections) {
    lines.push(title);
    for (const item of items) lines.push(item.text);
    if (extra) lines.push(extra);
    lines.push('');
  }
  return lines.join('\n').trimEnd();
};
