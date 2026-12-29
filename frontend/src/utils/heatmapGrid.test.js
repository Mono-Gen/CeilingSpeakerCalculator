// 実行: frontend ディレクトリで `node --test src/utils/heatmapGrid.test.js`
import test from 'node:test';
import assert from 'node:assert/strict';
import { fitHeatmapStep, DRAW_BUDGET, CELL_OVERHEAD } from './heatmapGrid.js';

const room = (w, d, x = 0, y = 0) => ({ vertices: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + d }, { x, y: y + d }] });
const spks = (n, x = 1, y = 1) => Array.from({ length: n }, () => ({ x, y }));
// 実際の描画と同じ数え方(両端を含む for ループ)で、計算量を独立に数える
const work = (z, n, step) => {
    const xs = z.vertices.map(v => v.x), ys = z.vertices.map(v => v.y);
    const w = Math.max(...xs) - Math.min(...xs), d = Math.max(...ys) - Math.min(...ys);
    return (Math.floor(w / step) + 1) * (Math.floor(d / step) + 1) * ((n + 1) * z.vertices.length + CELL_OVERHEAD);
};

test('普通の広さなら、設定した間隔のまま', () => {
    assert.deepEqual(fitHeatmapStep([room(10, 10)], spks(4), 0.2), { step: 0.2, coarsened: false });
    assert.deepEqual(fitHeatmapStep([room(50, 50)], spks(64), 0.2), { step: 0.2, coarsened: false });
});

test('間隔の下限は 5cm。下限への引き上げは「粗くした」とは扱わない', () => {
    assert.deepEqual(fitHeatmapStep([room(5, 5)], [], 0.001), { step: 0.05, coarsened: false });
});

test('極端に広い部屋・細長い部屋・スピーカーが多い部屋でも、計算量が上限に収まる', () => {
    for (const [z, n] of [[room(200000, 200000), 0], [room(200000, 0.1), 3], [room(0.1, 200000), 3], [room(100, 100), 500]]) {
        const r = fitHeatmapStep([z], spks(n, 0.05, 0.05), 0.05);
        const w = work(z, n, r.step);
        assert.ok(w <= DRAW_BUDGET, `${w}`);
        assert.equal(r.coarsened, w < work(z, n, 0.05));
    }
});

test('必要以上には粗くしない(正方形に近い部屋で、上限の半分以上を使う)', () => {
    const z = room(1000, 1000);
    assert.ok(work(z, 10, fitHeatmapStep([z], spks(10), 0.2).step) >= DRAW_BUDGET / 2);
});

test('上限は全ゾーンの合計で数える', () => {
    const zones = Array.from({ length: 100 }, (_, i) => room(100, 100, i * 200));
    const { step } = fitHeatmapStep(zones, [], 0.05);
    assert.ok(zones.reduce((sum, z) => sum + work(z, 0, step), 0) <= DRAW_BUDGET);
});

test('面積ゼロ、または壁とスピーカーだけで上限を超える場合も、必ず終わる', () => {
    assert.ok(Number.isFinite(fitHeatmapStep([room(0, 0)], [], 0.2).step));
    assert.ok(Number.isFinite(fitHeatmapStep([room(10, 10)], spks(5), 0.2, 1).step));
});

test('頂点が極端に多い部屋は、スピーカーが無くても粗くする', () => {
    const n = 50000;
    const vertices = Array.from({ length: n }, (_, i) => ({ x: 50 + 50 * Math.cos(2 * Math.PI * i / n), y: 50 + 50 * Math.sin(2 * Math.PI * i / n) }));
    const { step } = fitHeatmapStep([{ vertices }], [], 0.2);
    assert.ok(work({ vertices }, 0, step) <= DRAW_BUDGET);
});

test('ゾーンの数が極端に多くても落ちない', () => {
    const z = room(1, 1);
    assert.ok(Number.isFinite(fitHeatmapStep(Array.from({ length: 200000 }, () => z), [], 0.2).step));
});
