// 実行: frontend ディレクトリで `node --test src/utils/blueprintPath.test.js`
import test from 'node:test';
import assert from 'node:assert/strict';
import { isAbsoluteRef, rebaseBlueprint } from './blueprintPath.js';

const A = 'C:\\jobs\\a\\a.json', B = 'C:\\jobs\\b\\b.json';

test('絶対パス・URL と、相対パスを見分ける', () => {
    for (const s of ['C:\\x.png', '/home/x.png', '\\\\server\\x.png', 'data:image/png;base64,AA']) assert.equal(isAbsoluteRef(s), true, s);
    for (const s of ['x.png', 'img/x.png']) assert.equal(isAbsoluteRef(s), false, s);
});

test('別のフォルダへ保存: 保存した図面は新しい参照に、ほかの図面は元の場所の絶対パスになる', () => {
    const save = { oldPath: A, sourcePath: A, newPath: B, before: 'a_blueprint_2.png', after: 'b_blueprint.png' };
    assert.equal(rebaseBlueprint('a_blueprint_2.png', save), 'b_blueprint.png');
    assert.equal(rebaseBlueprint('a_blueprint.png', save), 'C:\\jobs\\a\\a_blueprint.png');
    assert.equal(rebaseBlueprint(null, save), null);
    assert.equal(rebaseBlueprint('C:\\pics\\x.png', save), 'C:\\pics\\x.png');
});

test('同じフォルダへの保存: 相対パスはそのまま、選んだばかりの絶対パスは保存後の参照になる', () => {
    const save = { oldPath: A, sourcePath: A, newPath: A, before: 'C:\\pics\\x.png', after: 'a_blueprint.png' };
    assert.equal(rebaseBlueprint('C:\\pics\\x.png', save), 'a_blueprint.png');
    assert.equal(rebaseBlueprint('a_old.png', save), 'a_old.png');
});

test('B へ保存した後に、A を基準に始めた保存が終わっても、同じ名前の別の図面と取り違えない', () => {
    const save = { oldPath: B, sourcePath: A, newPath: A, before: 'plan.png', after: 'plan.png' };
    assert.equal(rebaseBlueprint('plan.png', save), 'C:\\jobs\\b\\plan.png');
});

test('未保存のプロジェクト(基準の場所なし)の相対パスは変えない', () => {
    assert.equal(rebaseBlueprint('x.png', { oldPath: '', sourcePath: '', newPath: B, before: null, after: '' }), 'x.png');
});
