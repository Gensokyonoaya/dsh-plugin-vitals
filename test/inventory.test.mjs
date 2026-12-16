/**
 * 盘点单测：只测纯函数 parsePatchRows 与技能描述抽取（不碰真机 profile）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePatchRows, extractSkillCatalog, longestCommonPrefix } from '../bundle/lib/ingest/collectors/inventory.js';

test('parsePatchRows：识破折行列表与短形式，标记 disabled', () => {
  const text = `
# 注释行
- id: plugin-vitals
  name: dsh-plugin-vitals
  config: {}
- id: ego-browser
  disabled: true
- disabled: true
  id: ui-task-board
id: shorthand
`;
  const rows = parsePatchRows(text);
  assert.deepEqual(rows, [
    { id: 'plugin-vitals', disabled: false },
    { id: 'ego-browser', disabled: true },
    { id: 'ui-task-board', disabled: true },
    { id: 'shorthand', disabled: false },
  ]);
});

test('parsePatchRows：空文本与引号包裹的 id', () => {
  assert.deepEqual(parsePatchRows(''), []);
  assert.deepEqual(parsePatchRows("- id: 'a-b'"), [{ id: 'a-b', disabled: false }]);
});

test('extractSkillCatalog：累加 frontmatter description 的字符数', () => {
  const skills = [
    { description: '每月体检插件', body: '# 正文\n很长的说明' },
    { description: '  单插件明细  ', body: '' },
  ];
  const catalog = extractSkillCatalog(skills);
  assert.equal(catalog.count, 2);
  assert.equal(catalog.catalogChars, '每月体检插件'.length + '单插件明细'.length);
  assert.ok(catalog.bodyBytes > 0);
});

test('longestCommonPrefix：给未归属工具生成规则建议', () => {
  assert.equal(longestCommonPrefix(['task_board_list', 'task_board_create']), 'task_board_');
  assert.equal(longestCommonPrefix(['a', 'b']), '');
  assert.equal(longestCommonPrefix([]), '');
});
