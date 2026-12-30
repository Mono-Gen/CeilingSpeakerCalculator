// 実行: frontend ディレクトリで `node --test src`
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAndSanitizeProject } from './projectSanitizer.js';
import { isDirty, snapshotOf } from './history.js';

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

test('文字の項目がオブジェクトや配列でも、画面に出せる文字列になる', () => {
    const d = validateAndSanitizeProject({
        projectName: { a: 1 }, zones: [{ name: ['x'] }], probes: [{ name: {} }], speakers: [{ model: { b: 2 } }],
        library: [{ Model: 'A', url: {}, Type: [], Taps: 30 }]
    });
    for (const v of [d.projectName, d.zones[0].name, d.probes[0].name, d.speakers[0].model, d.library[0].url, d.library[0].Type]) {
        assert.equal(typeof v, 'string');
    }
    assert.equal(d.library[0].Taps, '30'); // 数値で書かれたタップも split できる
});

test('縮尺・拡大率が 0・負・非数なら既定値に、正しい値はそのまま', () => {
    for (const bad of [0, -5, 'abc', null, {}, 'Infinity']) {
        const d = validateAndSanitizeProject({ pixelsPerMeter: bad, zoom: bad });
        assert.equal(d.pixelsPerMeter, 50);
        assert.equal(d.zoom, 0.8);
    }
    const d = validateAndSanitizeProject({ pixelsPerMeter: 123.4, zoom: 2 });
    assert.equal(d.pixelsPerMeter, 123.4);
    assert.equal(d.zoom, 2);
});

test('表示範囲: 空欄(null)は残し、数値でないものは空欄に、範囲ごと無ければ既定値にする', () => {
    const d = validateAndSanitizeProject({ heatmapRange: { min: null, max: 'x' }, snrRange: 7 });
    assert.deepEqual(d.heatmapRange, { min: null, max: null });
    assert.deepEqual(d.snrRange, { min: 5, max: 40 });
    assert.deepEqual(validateAndSanitizeProject({ heatmapRange: { min: 50, max: 90 } }).heatmapRange, { min: 50, max: 90 });
});

test('重複した id は後の要素だけ付け直し、最初の要素の id は変えない', () => {
    const d = validateAndSanitizeProject({
        zones: [{ id: 'a' }, { id: 'a' }], speakers: [{ id: 1 }, { id: '1' }, { id: {} }], probes: [{ id: 'p' }, { id: 'p' }]
    });
    for (const [list, first] of [[d.zones, 'a'], [d.speakers, 1], [d.probes, 'p']]) {
        assert.equal(list[0].id, first);
        assert.equal(new Set(list.map(o => String(o.id))).size, list.length);
    }
});

test('スピーカーの数値: 空欄の取付高と出力は残し、非数は直す', () => {
    const d = validateAndSanitizeProject({ zones: [{ height: 3 }], speakers: [
        { x: 1, y: 2, z: null, lowZPower: null, tap: 'x', tx: {}, ty: 'y', mode: 'bad' },
        { x: 1, y: 2, z: 2.7, lowZPower: 40, tap: 30, tx: 5, ty: 6, mode: 'low-z' }
    ] });
    const pick = ({ z, lowZPower, tap, tx, ty, mode }) => ({ z, lowZPower, tap, tx, ty, mode });
    assert.deepEqual(pick(d.speakers[0]), { z: null, lowZPower: null, tap: 0, tx: 3, ty: 2, mode: 'high-z' });
    assert.deepEqual(pick(d.speakers[1]), { z: 2.7, lowZPower: 40, tap: 30, tx: 5, ty: 6, mode: 'low-z' });
});

test('旧取付高は最初の所属ゾーンの天井と一致する場合だけ追従に変換する', () => {
    const d = validateAndSanitizeProject({
        zones: [
            { x: 0, width: 4, height: 2.7 },
            { x: 2, width: 4, height: '4' },
            { x: 7, width: 2, height: null }
        ],
        speakers: [
            { x: 1, y: 2, z: 2.7 + 1e-10 },
            { x: 1, y: 2, z: 2.701 },
            { x: 3, y: 2, z: 2.7 },
            { x: 3, y: 2, z: 4 },
            { x: 5, y: 2, z: 4 },
            { x: 10, y: 2, z: 2.7 },
            { x: 8, y: 2, z: 3 },
            { x: 1, y: 2, z: null }
        ]
    });
    // 天井高が空欄のゾーンは、従来どおり3mとして読み込むため、3mのスピーカーは追従になる。
    assert.deepEqual(d.speakers.map(s => s.z), [null, 2.701, null, 4, null, 2.7, null, null]);
    assert.equal(d.zones[2].height, 3);
    const normalized = structuredClone(d);
    assert.deepEqual(validateAndSanitizeProject(d), normalized);
});

test('読込時の取付高変換は保存基準に含まれ、未保存変更にならない', () => {
    const project = validateAndSanitizeProject({
        zones: [{ height: 2.7 }],
        speakers: [{ x: 1, y: 2, z: 2.7 }]
    });
    assert.equal(project.speakers[0].z, null);
    const saved = snapshotOf(project);
    assert.equal(isDirty(project, saved), false);
    assert.equal(isDirty({ ...project, zones: project.zones.map(z => ({ ...z, height: 3 })) }, saved), true);
});

test('ライブラリ: 名前の無い機種や null は除き、正しい仕様の値は変えない', () => {
    const good = {
        Model: 'A', Type: 'subwoofer', FormFactor: 'box', Sensitivity: 88.5, Taps: '30,15', MaxPower: 40, ProgramPower: 80,
        FreqResponse: { min: 45, max: 180 }, FreqRange: { min: 32, max: 300 }, Profiles: { broadband: 115, f2k: 103.5 },
        H_Beam: 100, V_Beam: 80, Specs: [{ start: 32, end: 300, di: 3, sens: -1.5 }], url: 'https://example.com'
    };
    const d = validateAndSanitizeProject({ library: [null, 'x', { Model: '' }, {}, good, { Model: 'B', Specs: 'x', Profiles: 3 }] });
    assert.deepEqual(d.library.map(m => m.Model), ['A', 'B']);
    assert.deepEqual(d.library[0], good);
    assert.deepEqual(d.library[1].Specs, []);
});

test('未知の周波数は broadband に、図面の参照は文字列だけを受け付ける', () => {
    const d = validateAndSanitizeProject({ frequency: 'f16k', blueprintUrl: { x: 1 } });
    assert.equal(d.frequency, 'broadband');
    assert.equal(d.blueprintUrl, null);
    const ok = validateAndSanitizeProject({ frequency: 'f4k', blueprintUrl: 'a.png' });
    assert.equal(ok.frequency, 'f4k');
    assert.equal(ok.blueprintUrl, 'a.png');
});
