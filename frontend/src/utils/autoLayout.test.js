// 実行: frontend ディレクトリで `node --test src/utils/autoLayout.test.js`
// 期待値は Yamaha CISSCA の配置パターンの定義(間隔の倍率・カバーエリア)から導いており、実装出力のコピーではない。
import test from 'node:test';
import assert from 'node:assert/strict';
import { Acoustics as A } from '../acoustics.js';
import {
    generateLayout, evaluateLayout, mergeAutoLayout, spacingCoefficient, computeAutoRadius, isAutoLayoutModel,
    distToWalls, LAYOUT_MODES
} from './autoLayout.js';

const H = 2.7, EAR = 1.2;
const model = { Model: 'C', Type: 'full-range', FormFactor: 'ceiling', Sensitivity: 86, Taps: '8', MaxPower: 15, ProgramPower: 30, Profiles: { broadband: 110, f1k: 110, f2k: 100, f4k: 80 }, Specs: [] };
const R = A.getCoverageRadius(110, H - EAR);
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);
const rect = (w, d, ox = 0, oy = 0) => [{ x: ox, y: oy }, { x: ox + w, y: oy }, { x: ox + w, y: oy + d }, { x: ox, y: oy + d }];
const toSpeakers = (pts) => pts.map((p, i) => ({ id: 's' + i, model: 'C', x: p.x, y: p.y, z: H, tap: 8, mode: 'high-z', enabled: true }));
const gen = (v, mode, pattern = 'square', extra = {}) => generateLayout(v, { radius: R, mode, pattern, ...extra });
const evalLayout = (v, pts, extra = {}) => evaluateLayout({ vertices: v, speakers: toSpeakers(pts), library: [model], height: H, earLevel: EAR, radius: R, ...extra });
const L_SHAPE = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 4 }, { x: 4, y: 4 }, { x: 4, y: 10 }, { x: 0, y: 10 }];
// 細い2本の腕が下でつながる U 字(幅 1.2m の腕)
const U_SHAPE = [{ x: 0, y: 0 }, { x: 2.6, y: 0 }, { x: 2.6, y: 10 }, { x: 1.4, y: 10 }, { x: 1.4, y: 1 }, { x: 1.2, y: 1 }, { x: 1.2, y: 10 }, { x: 0, y: 10 }];

test('間隔の倍率: E2E=2r、1.4x=2.8r、2.0x=4r、Maximum Overlap=r', () => {
    assert.equal(spacingCoefficient('e2e'), 2);
    assert.equal(spacingCoefficient('x1.4'), 1.4 * 2);
    assert.equal(spacingCoefficient('x2'), 2 * 2);
    assert.equal(spacingCoefficient('maxOverlap'), 1);
    assert.equal(spacingCoefficient('minOverlap'), null, 'Minimum Overlap は根拠が薄いため実装しない');
});

test('受音面で -6dB の半径: 半径位置のレベルは直下より 6dB 低い', () => {
    const h = H - EAR, beam = 110;
    const axis = A.calculateSPL(86, 1, h, 0, beam);
    const dist = Math.hypot(R, h), angle = Math.atan2(R, h) * 180 / Math.PI;
    assert.ok(Math.abs((axis - A.calculateSPL(86, 1, dist, angle, beam)) - 6) < 0.01);
});

test('矩形の台数 = ceil(幅/s) × ceil(奥行/s)(正方格子・全モード)', () => {
    const W = 12, D = 20;
    for (const mode of LAYOUT_MODES) {
        const s = spacingCoefficient(mode) * R;
        const g = gen(rect(W, D), mode);
        assert.equal(g.points.length, Math.ceil(W / s - 1e-9) * Math.ceil(D / s - 1e-9), mode);
    }
});

test('重なりが大きいほど台数が増える(2.0x < 1.4x < E2E < Max。正方・千鳥とも)', () => {
    for (const pat of ['square', 'staggered']) {
        const n = LAYOUT_MODES.map(m => gen(rect(12, 20), m, pat).points.length);
        for (let i = 1; i < n.length; i++) assert.ok(n[i] > n[i - 1], `${pat} ${JSON.stringify(n)}`);
    }
});

test('全ての点が部屋の内側にあり、格子で置いた点は壁から最小クリアランス以上離れる', () => {
    for (const v of [rect(12, 20), L_SHAPE]) {
        for (const mode of LAYOUT_MODES) for (const pat of ['square', 'staggered']) {
            const g = gen(v, mode, pat);
            for (const p of g.points) {
                assert.ok(A.isPointInPolygon(p.x, p.y, v), `${mode}/${pat} (${p.x},${p.y})`);
                // 1cm への丸めの分だけ許容する
                assert.ok(distToWalls(p.x, p.y, v) >= g.clearance - 0.011, `${mode}/${pat} (${p.x},${p.y}) wall ${distToWalls(p.x, p.y, v)}`);
            }
        }
    }
});

test('L字: 切り欠き部分には置かず、両方の腕に配置される', () => {
    const g = gen(L_SHAPE, 'e2e');
    assert.ok(g.points.every(p => !(p.x > 4 && p.y > 4)));
    assert.ok(g.points.some(p => p.x > 5), 'right arm');
    assert.ok(g.points.some(p => p.y > 5), 'upper arm');
});

test('U字(細い2本の腕): 両方の腕に配置され、壁に遮られて無音になる領域が残らない', () => {
    for (const mode of LAYOUT_MODES) for (const pat of ['square', 'staggered']) {
        const g = generateLayout(U_SHAPE, { radius: 2, mode, pattern: pat });
        assert.ok(!g.error, `${mode}/${pat}`);
        assert.ok(g.points.some(p => p.x > 1.4), `right arm ${mode}/${pat}`);
        assert.ok(g.points.some(p => p.x < 1.2), `left arm ${mode}/${pat}`);
        for (const p of g.points) assert.ok(A.isPointInPolygon(p.x, p.y, U_SHAPE), `${mode}/${pat} (${p.x},${p.y})`);
        const ev = evaluateLayout({ vertices: U_SHAPE, speakers: toSpeakers(g.points), library: [model], height: H, earLevel: EAR, radius: 2 });
        assert.ok(ev.silent < 0.02, `${mode}/${pat} silent ${ev.silent}`);
    }
});

test('回転した矩形でも、軸平行の同じ矩形と同じ台数になる', () => {
    const rad = 30 * Math.PI / 180;
    const rotated = rect(12, 20).map(v => ({ x: v.x * Math.cos(rad) - v.y * Math.sin(rad) + 50, y: v.x * Math.sin(rad) + v.y * Math.cos(rad) + 50 }));
    for (const mode of LAYOUT_MODES) {
        assert.equal(gen(rotated, mode).points.length, gen(rect(12, 20), mode).points.length, mode);
    }
});

test('音圧ムラ: 間隔が広いほど大きく、重なるほど均一(Yamaha の説明と一致)', () => {
    const v = rect(12, 20);
    const sd = Object.fromEntries(LAYOUT_MODES.map(m => [m, evalLayout(v, gen(v, m).points).stdDev]));
    assert.ok(sd['x2'] > sd['x1.4'] && sd['x1.4'] > sd['e2e'] && sd['e2e'] > sd['maxOverlap'], JSON.stringify(sd));
});

test('カバー率: Maximum Overlap はすき間なし、E2E はすき間あり、2.0x は大きく欠ける', () => {
    const v = rect(12, 20);
    const cov = (m) => evalLayout(v, gen(v, m).points).coverage;
    assert.ok(cov('maxOverlap') >= 0.99);
    assert.ok(cov('e2e') < 0.99);
    assert.ok(cov('x2') < 0.5);
});

test('カバー率は壁による遮蔽を考慮する(半径内でも壁の向こうは覆われない)', () => {
    // 上の腕の切り欠き際(3.7,4.5)に 1 台。下の腕の(4.3,3.9)は距離 0.85m < 半径だが、壁の角に遮られる。
    const sp = [{ x: 3.7, y: 4.5 }];
    const ev = evalLayout(L_SHAPE, sp);
    // 独立に数えた期待値(距離と視線の両方を満たす点の割合)と、距離だけで数えた値を比べる
    let withLos = 0, distOnly = 0, total = 0;
    const step = ev.step;
    for (let x = step / 2; x <= 10; x += step) for (let y = step / 2; y <= 10; y += step) {
        if (!A.isPointInPolygon(x, y, L_SHAPE)) continue;
        total++;
        const near = Math.hypot(x - sp[0].x, y - sp[0].y) <= R;
        if (near) distOnly++;
        if (near && A.hasLineOfSight(sp[0].x, sp[0].y, x, y, L_SHAPE)) withLos++;
    }
    assert.ok(distOnly > withLos, 'この配置は、遮蔽を無視すると差が出る入力であること');
    close(ev.coverage, withLos / total, 1e-12);
});

test('壁の向こうにだけスピーカーがある領域は「無音」として数える', () => {
    const ev = evalLayout(L_SHAPE, [{ x: 9, y: 2 }]);
    assert.ok(ev.silent > 0.3, `${ev.silent}`);
    assert.ok(ev.coverage < 0.5, `${ev.coverage}`);
});

test('無効(enabled:false)なスピーカーはカバー率を増やさない', () => {
    const v = rect(1, 1);
    const on = { x: 0.125, y: 0.125 };
    const base = evalLayout(v, [on], { radius: 0.3 }).coverage;
    const sp = toSpeakers([on, { x: 0.75, y: 0.75 }]);
    sp[1].enabled = false;
    const withDisabled = evaluateLayout({ vertices: v, speakers: sp, library: [model], height: H, earLevel: EAR, radius: 0.3 }).coverage;
    close(withDisabled, base, 1e-12);
});

test('千鳥: 隣の行は半ピッチずれ、同じ入力は同じ結果(決定的)', () => {
    const a = gen(rect(12, 20), 'e2e', 'staggered');
    const b = gen(rect(12, 20), 'e2e', 'staggered');
    assert.deepEqual(a, b);
    const ys = [...new Set(a.points.map(p => p.y))].sort((p, q) => p - q);
    const row0 = a.points.filter(p => p.y === ys[0]).map(p => p.x);
    const row1 = a.points.filter(p => p.y === ys[1]).map(p => p.x);
    const pitch = row0[1] - row0[0];
    assert.ok(Math.abs((row1[0] - row0[0]) - pitch / 2) < 0.02);
});

test('極小の部屋でも 1 台は置く(半径が部屋より大きい場合)', () => {
    const g = gen(rect(1, 1), 'e2e');
    assert.equal(g.points.length, 1);
    assert.ok(A.isPointInPolygon(g.points[0].x, g.points[0].y, rect(1, 1)));
});

test('不正な入力はエラーを返し、例外・無限ループにならない', () => {
    assert.deepEqual(generateLayout(rect(5, 5), { radius: 0 }), { error: 'invalid-radius' });
    assert.deepEqual(generateLayout(rect(5, 5), { radius: NaN }), { error: 'invalid-radius' });
    assert.deepEqual(generateLayout(rect(5, 5), { radius: R, mode: 'bogus' }), { error: 'invalid-option' });
    assert.deepEqual(generateLayout(rect(5, 5), { radius: R, mode: 'minOverlap' }), { error: 'invalid-option' });
    assert.deepEqual(generateLayout(rect(5, 5), { radius: R, pattern: 'bogus' }), { error: 'invalid-option' });
    assert.deepEqual(generateLayout([{ x: 0, y: 0 }, { x: 1, y: 1 }], { radius: R }), { error: 'invalid-zone' });
    assert.deepEqual(generateLayout([{ x: 0, y: 0 }, { x: Infinity, y: 0 }, { x: 1, y: 1 }], { radius: R }), { error: 'invalid-zone' });
    assert.deepEqual(generateLayout(rect(1000, 1000), { radius: 0.5, mode: 'maxOverlap' }), { error: 'too-many' });
});

test('極小の部屋・極小の半径は拒否する(1cm への丸めで室外配置・重複が起きるため)', () => {
    // 回帰: 高さ 0.006m の矩形は、丸めで全点が y=0(室外)になっていた
    assert.deepEqual(generateLayout(rect(10, 0.006, 0, 0.001), { radius: 1 }), { error: 'invalid-zone' });
    assert.deepEqual(generateLayout(rect(0.004, 0.004), { radius: 0.003, mode: 'maxOverlap' }), { error: 'invalid-radius' });
});

test('どの配置でも、2 台が同じ座標に重ならない', () => {
    for (const v of [rect(3, 3), rect(12, 20), L_SHAPE, U_SHAPE]) {
        for (const mode of LAYOUT_MODES) for (const pat of ['square', 'staggered']) {
            const g = generateLayout(v, { radius: v === U_SHAPE ? 2 : R, mode, pattern: pat });
            if (g.error) continue;
            const keys = g.points.map(p => `${p.x},${p.y}`);
            assert.equal(new Set(keys).size, keys.length, `${mode}/${pat}`);
        }
    }
});

test('評価の計算量は上限内に収まる(巨大な部屋で UI が止まらない)', () => {
    // 回帰: 200m x 200m・天井 11.2m(半径が大きく 144 台になる)で、評価だけで約 16 秒かかっていた
    const big = rect(200, 200);
    const tallR = A.getCoverageRadius(110, 10);
    const g = generateLayout(big, { radius: tallR, mode: 'e2e' });
    assert.ok(!g.error, JSON.stringify(g));
    const ev = evaluateLayout({ vertices: big, speakers: toSpeakers(g.points), library: [model], height: 11.2, earLevel: 1.2, radius: tallR });
    assert.ok(ev.evaluations <= 1.5e6 * 1.1, `${ev.evaluations} evaluations (${g.points.length} speakers)`);
    assert.ok(ev.step > 0.25, 'step should be coarsened');
    // 小さな部屋では既定の刻みのまま
    assert.equal(evalLayout(rect(12, 20), gen(rect(12, 20), 'e2e').points).step, 0.25);
});

test('mergeAutoLayout: 同ゾーンの自動配置は必ず置換し、手動配置は指定時のみ、他ゾーンの自動配置は常に残す', () => {
    const zoneA = { vertices: rect(10, 10) };
    const sp = (id, x, y, extra = {}) => ({ id, x, y, ...extra });
    const existing = [
        sp('autoA', 1, 1, { auto: true, autoZone: 'A' }),
        sp('autoB', 2, 2, { auto: true, autoZone: 'B' }), // 位置は A の内側だが B のもの
        sp('manualInA', 3, 3),
        sp('manualOut', 50, 50)
    ];
    const placed = [sp('new', 5, 5, { auto: true, autoZone: 'A' })];
    const ids = (r) => r.map(s => s.id).sort();
    assert.deepEqual(ids(mergeAutoLayout(existing, placed, zoneA, 'A', false)), ['autoB', 'manualInA', 'manualOut', 'new']);
    assert.deepEqual(ids(mergeAutoLayout(existing, placed, zoneA, 'A', true)), ['autoB', 'manualOut', 'new']);
});

test('computeAutoRadius: 天井型のみ対象。壁掛・サブウーファー・取付高と耳高の差が30cm未満はエラー', () => {
    const zone = { height: H, earLevel: EAR };
    const ok = computeAutoRadius(model, zone);
    assert.ok(ok.radius > 0 && Math.abs(ok.throwHeight - (H - EAR)) < 1e-12);
    assert.deepEqual(computeAutoRadius({ ...model, FormFactor: 'box' }, zone), { error: 'unsupported-model' });
    assert.deepEqual(computeAutoRadius({ ...model, Type: 'subwoofer' }, zone), { error: 'unsupported-model' });
    assert.deepEqual(computeAutoRadius(null, zone), { error: 'unsupported-model' });
    assert.deepEqual(computeAutoRadius(model, { height: 1.2, earLevel: 1.2 }), { error: 'invalid-height' });
    assert.deepEqual(computeAutoRadius(model, { height: 1.25, earLevel: 1.2 }), { error: 'invalid-height' });
    assert.deepEqual(computeAutoRadius(model, { height: 'x', earLevel: 1.2 }), { error: 'invalid-height' });
    assert.ok(computeAutoRadius(model, { height: 1.5, earLevel: 1.2 }).radius > 0);
    assert.equal(isAutoLayoutModel({ ...model, FormFactor: undefined }), true);
});

test('DI 付きの機種では、カバー半径もビーム角(DI 由来)に従う(円・計算・配置で同じ値)', () => {
    const withDi = { ...model, Specs: [{ start: 0, end: 99999, di: 6, sens: 0 }] };
    const zone = { height: H, earLevel: EAR };
    const beam = A.getCeilingBeam(withDi, 'broadband');
    close(computeAutoRadius(withDi, zone).radius, A.getCoverageRadius(beam, H - EAR));
    assert.notEqual(computeAutoRadius(withDi, zone).radius, computeAutoRadius(model, zone).radius);
});

// ---- Codex 監査(2 周目)の再現入力 ----
// 100m の部屋に、幅 1.2m の長い枝がつながる形。(a, b) = 枝の左右の x 座標
const branchRoom = (a, b) => [[0, 0], [100, 0], [100, 40], [b, 40], [b, 100], [a, 100], [a, 40], [0, 40]].map(([x, y]) => ({ x, y }));

test('標本の刻みより細い枝(幅 1.2m)にも、見通せるスピーカーが届く', () => {
    const v = branchRoom(40.32, 41.52);
    const g = generateLayout(v, { radius: 2, mode: 'e2e' });
    assert.ok(!g.error, JSON.stringify(g));
    const reach = 1.5 * spacingCoefficient('e2e') * 2;
    // 枝の中の点(壁から 0.3m 以上離れた中央付近)が、どれも見通せるスピーカーから reach 以内にある
    for (let y = 45; y <= 99; y += 6) {
        const p = { x: 40.92, y };
        assert.ok(g.points.some(q => Math.hypot(q.x - p.x, q.y - p.y) <= reach && A.hasLineOfSight(q.x, q.y, p.x, p.y, v)), `branch point y=${y}`);
    }
});

test('補った点が 1cm への丸めで壁の外に出ない', () => {
    const v = branchRoom(39.1191, 40.3191);
    const g = generateLayout(v, { radius: 2, mode: 'e2e' });
    assert.ok(!g.error);
    for (const p of g.points) assert.ok(A.isPointInPolygon(p.x, p.y, v), `(${p.x},${p.y})`);
});

test('回転した千鳥配置でも、浮動小数点の誤差で台数が減らない', () => {
    const rad = 30 * Math.PI / 180;
    const sq = rect(1, 1).map(v => ({ x: v.x * Math.cos(rad) - v.y * Math.sin(rad) + 1.1, y: v.x * Math.sin(rad) + v.y * Math.cos(rad) + 0.1 }));
    const a = generateLayout(sq, { radius: 0.3, mode: 'x1.4', pattern: 'staggered' });
    const b = generateLayout(rect(1, 1), { radius: 0.3, mode: 'x1.4', pattern: 'staggered' });
    assert.equal(a.points.length, b.points.length);
});

test('壁の小さな切り欠きがあっても、千鳥の角を未カバーと誤認して台数を増やさない', () => {
    const plain = rect(8, 35);
    const notched = [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 35 }, { x: 4.01, y: 35 }, { x: 4, y: 34.99 }, { x: 3.99, y: 35 }, { x: 0, y: 35 }];
    for (const mode of ['x2', 'x1.4', 'e2e']) {
        const n1 = generateLayout(plain, { radius: 2, mode, pattern: 'staggered' }).points.length;
        const n2 = generateLayout(notched, { radius: 2, mode, pattern: 'staggered' }).points.length;
        assert.equal(n2, n1, mode);
    }
});

test('評価の計算量は、細長い部屋でも上限を超えない(標本数の切り上げを含めて)', () => {
    const v = rect(1499, 0.1251);
    const sp = toSpeakers(Array.from({ length: 500 }, (_, i) => ({ x: 1 + i * 3, y: 0.06 })));
    const ev = evaluateLayout({ vertices: v, speakers: sp, library: [model], height: H, earLevel: EAR, radius: R });
    assert.ok(ev.evaluations <= 1.5e6, `${ev.evaluations}`);
});

test('小さな部屋でも標本が 0 件にならず、カバー率を評価できる', () => {
    const v = rect(0.1, 0.1);
    const ev = evaluateLayout({ vertices: v, speakers: toSpeakers([{ x: 0.05, y: 0.05 }]), library: [model], height: H, earLevel: EAR, radius: 2 });
    assert.ok(ev.samples >= 1);
    assert.equal(ev.coverage, 1);
});

test('computeAutoRadius: ちょうど 30cm の高さ差は、浮動小数点の誤差があっても受理する', () => {
    assert.ok(computeAutoRadius(model, { height: 1.4, earLevel: 1.1 }).radius > 0);
});

test('巨大な部屋(標本の刻みが 1.2m 超)でも、刻みより細い枝(幅 0.7m)に届く', () => {
    // 300m x 300m では格子標本の刻みが約 1.22m(x = 0.61 + 1.22k。101.04 と 102.27 の間は標本が無い)になり、
    // x=101.3〜102.0(幅 0.7m)の枝は格子だけでは標本点が 1 つも入らない。
    // 壁の内側すぐに取る標本点があって初めて、この枝の無音域を検出できる。
    const v = [[0, 0], [300, 0], [300, 120], [102, 120], [102, 300], [101.3, 300], [101.3, 120], [0, 120]].map(([x, y]) => ({ x, y }));
    const radius = 8;
    const g = generateLayout(v, { radius, mode: 'e2e' });
    assert.ok(!g.error, JSON.stringify(g));
    const reach = 1.5 * spacingCoefficient('e2e') * radius;
    for (let y = 130; y <= 290; y += 20) {
        const p = { x: 101.65, y };
        assert.ok(g.points.some(q => Math.hypot(q.x - p.x, q.y - p.y) <= reach && A.hasLineOfSight(q.x, q.y, p.x, p.y, v)), `branch point y=${y}`);
    }
});

test('細長い部屋でも、カバー率は面積の割合になる(短い辺が刻みより狭い場合)', () => {
    // 20m × 0.1m の中央に 1 台、半径 1m。覆うのは長さ約 2m 分なので、面積の約 10%
    const strip = { speakers: toSpeakers([{ x: 10, y: 0.05 }]), library: [model], height: H, earLevel: EAR, radius: 1 };
    const wide = evaluateLayout({ vertices: rect(20, 0.1), ...strip });
    assert.ok(Math.abs(wide.coverage - 0.1) <= 0.02, `${wide.coverage}`);
    // 縦横を入れ替えても同じ
    const tall = evaluateLayout({ vertices: rect(0.1, 20), ...strip, speakers: toSpeakers([{ x: 0.05, y: 10 }]) });
    assert.ok(Math.abs(tall.coverage - 0.1) <= 0.02, `${tall.coverage}`);
});
test('升目の中心がすべて部屋の外になる形でも、部屋の内側で評価する', () => {
    // 右上の角に沿った細い形。0.2m 四方の中心 (0.1, 0.1) は部屋の外
    const v = [{ x: 0, y: 0.2 }, { x: 0.04, y: 0.19 }, { x: 0.19, y: 0.04 }, { x: 0.2, y: 0 }, { x: 0.2, y: 0.2 }];
    assert.equal(A.isPointInPolygon(0.1, 0.1, v), false);
    // 部屋全体が半径 2m に入るので、カバー率は 100%
    const ev = evaluateLayout({ vertices: v, speakers: toSpeakers([{ x: 0.17, y: 0.17 }]), library: [model], height: H, earLevel: EAR, radius: 2 });
    assert.ok(ev.samples >= 1);
    assert.equal(ev.coverage, 1);
});