// 実行: frontend ディレクトリで `node --test src/utils/speakerLibrary.test.js`
import test from 'node:test';
import assert from 'node:assert/strict';
import { upsertSpeakers, renameInLibrary, removeFromLibrary, renamePlacedModel, saveSpeakers, sameSpec, resolveProjectLibrary } from './speakerLibrary.js';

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

test('sameSpec: 保存で落ちる違い(無い項目と 0・空)は同じ、計算に使う値の違いは別とみなす', () => {
    const js = { Model: 'A', Sensitivity: 90, Specs: [{ start: 1, end: 2, di: 3, sens: null }] };
    const go = { Model: 'A', Type: '', FormFactor: '', Sensitivity: 90, MaxPower: 0, ProgramPower: 0, FreqResponse: { min: 0, max: 0 },
        FreqRange: { min: 0, max: 0 }, Profiles: null, H_Beam: 0, V_Beam: 0, Specs: [{ start: 1, end: 2, di: 3, sens: 0 }], url: '' };
    assert.equal(sameSpec(js, go), true);
    assert.equal(sameSpec(go, { ...go, url: 'https://example.com' }), true);
    for (const diff of [{ Sensitivity: 91 }, { Taps: '30' }, { ProgramPower: 5 }, { Profiles: { f1k: 90 } }, { H_Beam: 90 }, { Specs: [] }, { FreqResponse: { min: 80, max: 0 } }]) {
        assert.equal(sameSpec(go, { ...go, ...diff }), false, JSON.stringify(diff));
    }
});

test('resolve: 使われている機種はプロジェクトの仕様を使い、手元の一覧は変えない', () => {
    const local = [spk('A', 80), spk('B', 85)];
    const r = resolveProjectLibrary(local, [spk('A', 95), spk('N', 70)], ['A', 'N']);
    assert.deepEqual(r.library, [spk('A', 95), spk('B', 85), spk('N', 70)]);
    assert.deepEqual(r.conflicts, ['A']);
    assert.deepEqual(names(r.added), ['N']);
    assert.deepEqual(local, [spk('A', 80), spk('B', 85)]);
});

test('resolve: 仕様が同じ、または配置されていない機種は、手元のものを使い知らせない', () => {
    const r = resolveProjectLibrary([spk('A', 80), spk('B', 85)], [spk('A', 80), spk('B', 99)], ['A']);
    assert.deepEqual(r.library, [spk('A', 80), spk('B', 85)]);
    assert.deepEqual(r.conflicts, []);
    assert.deepEqual(r.added, []);
});

test('saveSpeakers: 保存先に別の仕様が既にあった場合は、その仕様を saved に入れる', async () => {
    const { saved } = await saveSpeakers([spk('A', 99)], async () => spk('A', 88));
    assert.deepEqual(saved, [spk('A', 88)]);
});
