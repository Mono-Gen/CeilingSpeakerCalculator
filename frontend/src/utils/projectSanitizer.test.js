// 実行: frontend ディレクトリで `node --test src`
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAndSanitizeProject } from './projectSanitizer.js';

const allFinite = (z) => z.vertices.every(v => Number.isFinite(v.x) && Number.isFinite(v.y));

test('オブジェクト以外は拒否する', () => {
    assert.throws(() => validateAndSanitizeProject(null));
    assert.throws(() => validateAndSanitizeProject([]));
    assert.throws(() => validateAndSanitizeProject('x'));
});

test('zones / probes が空でも最低1件が補われる', () => {
    const d = validateAndSanitizeProject({ zones: [], probes: [] });
    assert.equal(d.zones.length, 1);
    assert.equal(d.probes.length, 1);
    assert.equal(d.zones[0].vertices.length, 4);
});

test('頂点が3未満なら x/y/width/depth から矩形を作る', () => {
    const d = validateAndSanitizeProject({ zones: [{ id: 'a', x: 2, y: 3, width: 4, depth: 5, vertices: [] }] });
    assert.deepEqual(d.zones[0].vertices, [{ x: 2, y: 3 }, { x: 6, y: 3 }, { x: 6, y: 8 }, { x: 2, y: 8 }]);
});

test('非有限座標(Infinity/NaN)は有限値に直る(描画の無限ループ防止)', () => {
    const d = validateAndSanitizeProject({
        zones: [{ id: 'a', x: 'Infinity', y: 'NaN', width: 'Infinity', depth: -1, vertices: [] }],
        speakers: [{ x: 'Infinity', y: 'abc' }],
        probes: [{ x: 'Infinity', y: 1 }],
        gridSize: 'Infinity', ambientNoise: 'Infinity'
    });
    assert.ok(allFinite(d.zones[0]));
    assert.ok(Number.isFinite(d.speakers[0].x) && Number.isFinite(d.speakers[0].y));
    assert.ok(Number.isFinite(d.probes[0].x));
    assert.equal(d.gridSize, 0.2);
    assert.equal(d.ambientNoise, 40);
});

test('不正な頂点(null・非数)を1つでも含めば作り直す', () => {
    const d = validateAndSanitizeProject({ zones: [{ id: 'a', vertices: [null, { x: 1, y: 0 }, { x: 0, y: 1 }] }] });
    assert.equal(d.zones[0].vertices.length, 4);
    assert.ok(allFinite(d.zones[0]));
});

test('正常な頂点はそのまま保持される', () => {
    const v = [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }];
    const d = validateAndSanitizeProject({ zones: [{ id: 'a', vertices: v }] });
    assert.deepEqual(d.zones[0].vertices, v);
});

test('null 要素が混ざった配列でも落ちない', () => {
    const d = validateAndSanitizeProject({ zones: [null, { id: 'a' }], speakers: [null], probes: [null] });
    assert.equal(d.zones.length, 1);
    assert.equal(d.speakers.length, 0);
    assert.equal(d.probes.length, 1);
});

test('桁あふれする極端な値や、グリッド刻みを吸収する巨大座標は許容範囲外として補正される', () => {
    const d = validateAndSanitizeProject({
        zones: [
            { id: 'a', x: 1e308, y: 0, width: 1e308, depth: 10, vertices: [] },
            { id: 'b', vertices: [{ x: 1e16, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 5 }] }
        ]
    });
    d.zones.forEach(z => z.vertices.forEach(v => {
        assert.ok(Number.isFinite(v.x) && Math.abs(v.x) <= 100000);
        assert.ok(Number.isFinite(v.y) && Math.abs(v.y) <= 100000);
    }));
});

test('null / true / 空文字の座標は 0 や 1 として通さず、頂点ごと作り直す', () => {
    for (const bad of [null, true, '', '  ']) {
        const d = validateAndSanitizeProject({ zones: [{ id: 'a', vertices: [{ x: bad, y: bad }, { x: 5, y: 0 }, { x: 0, y: 5 }] }] });
        assert.equal(d.zones[0].vertices.length, 4, `input ${JSON.stringify(bad)}`);
        assert.deepEqual(d.zones[0].vertices[0], { x: 0, y: 0 });
        assert.deepEqual(d.zones[0].vertices[1], { x: 10, y: 0 });
    }
});

test('数値文字列の座標は数値に正規化して受け付ける', () => {
    const d = validateAndSanitizeProject({ zones: [{ id: 'a', vertices: [{ x: '1', y: '2' }, { x: 5, y: 0 }, { x: 0, y: 5 }] }] });
    assert.deepEqual(d.zones[0].vertices[0], { x: 1, y: 2 });
});
