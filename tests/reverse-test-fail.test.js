const test = require('node:test');
const assert = require('node:assert/strict');

test('闸门反向测试：故意让测试失败，验证 PR 无法合并', () => {
  assert.equal(1, 2, 'REVERSE_TEST_EXPECTED_FAILURE');
});
