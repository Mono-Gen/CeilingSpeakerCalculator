import test from 'node:test';
import assert from 'node:assert/strict';
import { Acoustics } from '../acoustics.js';
import { effectiveEarHeight, effectiveMountHeight } from './mountHeight.js';
import { computeAutoRadius, evaluateLayout } from './autoLayout.js';
import { createHistory, recordChange, restoreSnapshot, undo } from './history.js';

const model = { Model: 'C', Sensitivity: 86, ProgramPower: 1, Profiles: { broadband: 110 } };
const rectangle = (left, right, bottom) => [
    { x: left, y: 0 }, { x: right, y: 0 }, { x: right, y: bottom }, { x: left, y: bottom }
];
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);
const onAxis = (mountHeight, earLevel) => 86 - 20 * Math.log10(mountHeight - earLevel);

test('無効な耳高は1.2 m、0 mは有効。天井型とボックス型の軸上音圧も同じ耳高を使う', () => {
    const speaker = { x: 0, y: 0, z: null, tx: 0, ty: 0 };
    const box = { ...model, FormFactor: 'box' };
    for (const raw of [null, undefined, '', ' ', 'x', '1m', -1, '-1', NaN, Infinity, 'Infinity', false, []]) {
        assert.equal(effectiveEarHeight(raw), 1.2);
        close(Acoustics.getContribution(speaker, model, 0, 0, 3, raw), onAxis(3, 1.2));
        close(Acoustics.getContribution(speaker, box, 0, 0, 3, raw), onAxis(3, 1.2));
    }
    for (const raw of [0, '0']) {
        assert.equal(effectiveEarHeight(raw), 0);
        close(Acoustics.getContribution(speaker, model, 0, 0, 3, raw), onAxis(3, 0));
    }
    assert.equal(effectiveEarHeight('1.5'), 1.5);
    assert.deepEqual(computeAutoRadius(model, { height: 3, earLevel: null }), { error: 'invalid-height' });
});

test('天井高の入力中も個別値を保持し、ほかのゾーンの取付高を変えない。Undo で元の取付高に戻る', () => {
    const original = {
        zones: [
            { id: 'a', height: 2.7, vertices: rectangle(0, 4, 4) },
            { id: 'b', height: 4, vertices: rectangle(5, 9, 4) }
        ],
        speakers: [{ x: 1, y: 1, z: null }, { x: 2, y: 2, z: 2.5 }, { x: 6, y: 1, z: null }]
    };
    const heights = ({ zones, speakers }) => speakers.map(s => effectiveMountHeight(s.z, Acoustics.getSpeakerZone(s, zones).height));
    assert.deepEqual(heights(original), [2.7, 2.5, 4]);

    let history = createHistory();
    let current = original;
    // 270 cm から空欄、3 cm、30 cm、300 cm の順に打ち直す。
    for (const [index, [height, expected]] of [
        [null, [3, 2.5, 4]], [0.03, [0.03, 0.03, 4]], [0.3, [0.3, 0.3, 4]], [3, [3, 2.5, 4]]
    ].entries()) {
        const next = { ...current, zones: current.zones.map(z => z.id === 'a' ? { ...z, height } : z) };
        history = recordChange(history, current, next, 100 * index);
        assert.deepEqual(heights(next), expected);
        assert.deepEqual(next.speakers.map(s => s.z), [null, 2.5, null]);
        current = next;
    }

    const restored = restoreSnapshot(current, undo(history, current).snapshot);
    assert.deepEqual(restored, original);
    assert.deepEqual(heights(restored), [2.7, 2.5, 4]);
});

test('空欄・不正な天井高は既定の3 m。個別値の0 mは有効な指定', () => {
    for (const raw of [null, undefined, '', ' ', 'x', '2.5m', 0, -1, NaN, Infinity, 'Infinity', true, []]) {
        assert.equal(effectiveMountHeight(null, raw), 3);
        assert.equal(effectiveMountHeight(2, raw), 2);
        assert.equal(effectiveMountHeight(4, raw), 3);
        close(Acoustics.getContribution({ x: 0, y: 0, z: 4 }, model, 0, 0, raw, 1), onAxis(3, 1));
    }
    assert.equal(effectiveMountHeight(null, '2.7'), 2.7);
    assert.equal(effectiveMountHeight(0, null), 0);
});

test('音圧と配置評価は同じ実効取付高を使う', () => {
    const vertices = rectangle(0, 2, 2);
    for (const [height, z, expected] of [
        [2.7, null, 2.7], [4, null, 4], [2.7, 3.5, 2.7], [4, 3.5, 3.5],
        ['', null, 3], ['x', 2.5, 2.5]
    ]) {
        const speaker = { model: model.Model, x: 1, y: 1, z };
        const earLevel = 1;
        const spl = onAxis(expected, earLevel);
        close(Acoustics.getContribution(speaker, model, 1, 1, height, earLevel), spl);
        const evaluation = evaluateLayout({ vertices, speakers: [speaker], library: [model], height, earLevel, step: 2 });
        assert.equal(evaluation.samples, 1);
        close(evaluation.mean, spl);
    }
});

test('重複するA・Bのスピーカーは、Bだけに属する受聴点でもAの天井高に追従する', () => {
    const a = { height: 2.7, vertices: rectangle(0, 4, 4) };
    const b = { height: 4, vertices: rectangle(2, 8, 4) };
    const zones = [a, b];
    const speaker = { model: model.Model, x: 3, y: 2, z: null };
    const earLevel = 1.2;
    const x = 5;
    const y = 2;
    assert.equal(Acoustics.findZoneAt(x, y, zones), b);
    assert.equal(Acoustics.getSpeakerZone(speaker, zones), a);
    assert.equal(Acoustics.getSpeakerZone({ x: 9, y: 2 }, zones), a);

    const distance = Math.hypot(2, 1.5);
    const angle = Math.atan2(2, 1.5) * 180 / Math.PI;
    const spl = 86 - 20 * Math.log10(distance) - 6 * (angle / 55) ** 2;
    close(Acoustics.getContribution(speaker, model, x, y, Acoustics.getSpeakerZone(speaker, zones).height, earLevel), spl);
    const evaluation = evaluateLayout({
        vertices: b.vertices, speakers: [speaker], library: [model], height: b.height, zones, earLevel, step: 6
    });
    assert.equal(evaluation.samples, 1);
    close(evaluation.mean, spl);
});
