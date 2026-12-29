// 実行: frontend ディレクトリで `node --test src/utils/speakerLibrary.test.js`
import test from 'node:test';
import assert from 'node:assert/strict';
import { upsertSpeakers, renameInLibrary, removeFromLibrary, renamePlacedModel, saveSpeakers } from './speakerLibrary.js';

const spk = (Model, Sensitivity = 90) => ({ Model, Sensitivity });
const names = (lib) => lib.map(m => m.Model);

test('upsert: 同名は置き換え、新しい名前は末尾に足し、元の配列は変えない', () => {
    const lib = [spk('A', 80), spk('B')];
    const next = upsertSpeakers(lib, [spk('A', 95), spk('C')]);
    assert.deepEqual(next, [spk('A', 95), spk('B'), spk('C')]);
    assert.deepEqual(lib, [spk('A', 80), spk('B')]);
});

test('rename: 古い名前は残らず、並び順を保つ', () => {
    assert.deepEqual(names(renameInLibrary([spk('A'), spk('B'), spk('C')], 'B', spk('X'))), ['A', 'X', 'C']);
});

test('rename: 一覧に古い名前が無くても、新しい機種は一覧に入る', () => {
    assert.deepEqual(names(renameInLibrary([spk('A')], 'missing', spk('X'))), ['A', 'X']);
    assert.deepEqual(names(renameInLibrary([], 'missing', spk('X'))), ['X']);
});

test('remove: 指定した機種だけを除く', () => {
    assert.deepEqual(names(removeFromLibrary([spk('A'), spk('B')], 'A')), ['B']);
});

test('配置済みスピーカーの機種名を付け替え、ほかの項目と元の配列は変えない', () => {
    const placed = [{ id: 1, model: 'A', x: 3 }, { id: 2, model: 'B', x: 4 }];
    assert.deepEqual(renamePlacedModel(placed, 'A', 'X'), [{ id: 1, model: 'X', x: 3 }, { id: 2, model: 'B', x: 4 }]);
    assert.equal(placed[0].model, 'A');
    assert.equal(renamePlacedModel(placed, 'none', 'X'), placed);
});

test('saveSpeakers: 失敗した機種だけを failed に入れ、残りの保存は続ける', async () => {
    const written = [];
    const { saved, failed } = await saveSpeakers([spk('A'), spk('bad'), spk('C')], async (s) => {
        if (s.Model === 'bad') throw new Error('disk full');
        written.push(s.Model);
    });
    assert.deepEqual(written, ['A', 'C']);
    assert.deepEqual(names(saved), ['A', 'C']);
    assert.equal(failed.length, 1);
    assert.equal(failed[0].spk.Model, 'bad');
    assert.equal(failed[0].error.message, 'disk full');
});

test('saveSpeakers: 同じ名前が複数あれば、後のものを1回だけ保存する', async () => {
    const written = [];
    await saveSpeakers([spk('A', 80), spk('A', 95)], async (s) => { written.push(s.Sensitivity); });
    assert.deepEqual(written, [95]);
});
