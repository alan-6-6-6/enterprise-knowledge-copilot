const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTopic, buildKeyPoints } = require('../src/summary-rules.js');

const ICP_H1 = '京ICP备05070218号-3 京公网安备 11010202001001号';
const FOOTER_H2 = '版权声明与网站支持IPv6';
const TITLE = '政务服务制度汇编与办理指引 | 中国政府网';
const BODY_H1 = '差旅补贴与报销凭证管理规范';

test('AC-59 / AC-60：页脚内标题与含 ICP备/公网安备 的 h1 不采用，回退 <title> 去站点后缀', () => {
  const page = {
    title: TITLE,
    headings: [
      { tag: 'H1', text: ICP_H1, inFooter: false },
      { tag: 'H2', text: FOOTER_H2, inFooter: true }
    ],
    text: '各部门应通过统一平台公开办理进度与结果，不得要求申请人重复提交已在平台共享的材料。'
  };
  assert.equal(buildTopic(page), '政务服务制度汇编与办理指引');
  assert.ok(!buildTopic(page).includes('ICP备'));
  assert.ok(!buildTopic(page).includes('公网安备'));
  assert.ok(!buildTopic(page).includes(FOOTER_H2));
});

test('AC-61：正文合格 h1 优先于 <title> 回退，页脚备案号标题不抢先', () => {
  const page = {
    title: TITLE,
    headings: [
      { tag: 'H1', text: BODY_H1, inFooter: false },
      { tag: 'H1', text: ICP_H1, inFooter: false },
      { tag: 'H2', text: FOOTER_H2, inFooter: true }
    ],
    text: '各部门应通过统一平台公开办理进度与结果，不得要求申请人重复提交已在平台共享的材料。'
  };
  assert.equal(buildTopic(page), BODY_H1);
});

test('AC-59：inFooter 标记的 h1 即使不含备案号也不采用', () => {
  const page = {
    title: TITLE,
    headings: [{ tag: 'H1', text: '友情链接与网站地图', inFooter: true }],
    text: '各部门应通过统一平台公开办理进度与结果，不得要求申请人重复提交已在平台共享的材料。'
  };
  assert.equal(buildTopic(page), '政务服务制度汇编与办理指引');
});

test('AC-60：无合格标题且无 <title> 时显示空态固定提示', () => {
  assert.equal(buildTopic({
    title: '',
    headings: [{ tag: 'H1', text: ICP_H1, inFooter: false }],
    text: ''
  }), '未能识别页面主题。');
});

test('页脚备案号标题不作为标题排除集污染关键要点', () => {
  const page = {
    title: TITLE,
    headings: [{ tag: 'H1', text: ICP_H1, inFooter: false }],
    text: ICP_H1 + '\n各部门应通过统一平台公开办理进度与结果，不得要求申请人重复提交已在平台共享的材料。'
  };
  const key = buildKeyPoints(page);
  assert.ok(key.items.some((i) => i.text.startsWith('各部门应通过统一平台')));
});
