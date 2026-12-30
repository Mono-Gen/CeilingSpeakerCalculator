// 実行: frontend ディレクトリで `node --test src`
// 期待値は TechReference の定義(物理の定義)から導いており、実装の出力のコピーではない。
import test from 'node:test';
import assert from 'node:assert/strict';
import { Acoustics as A } from './acoustics.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);

test('同じ音圧の2音源の合成は +3.01 dB', () => {
    close(A.sumSPL([80, 80]), 80 + 10 * Math.log10(2));
});

test('有効な音源が無ければ -Infinity', () => {
    assert.equal(A.sumSPL([]), -Infinity);
    assert.equal(A.sumSPL([-Infinity, -Infinity]), -Infinity);
});

test('距離が2倍になると -6.02 dB (逆二乗則・軸上)', () => {
    const near = A.calculateSPL(86, 1, 1, 0, 110);
    const far = A.calculateSPL(86, 1, 2, 0, 110);
    close(near - far, 20 * Math.log10(2));
});

test('電力が2倍になると +3.01 dB', () => {
    close(A.calculateSPL(86, 2, 1, 0, 110) - A.calculateSPL(86, 1, 1, 0, 110), 10 * Math.log10(2));
});

test('公称指向角の半分の角度で -6 dB', () => {
    close(A.calculateSPL(86, 1, 1, 0, 110) - A.calculateSPL(86, 1, 1, 55, 110), 6);
});

test('多角形の内外判定', () => {
    const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    assert.equal(A.isPointInPolygon(5, 5, sq), true);
    assert.equal(A.isPointInPolygon(11, 5, sq), false);
});

test('L字の壁で遮蔽される', () => {
    const L = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 4 }, { x: 4, y: 4 }, { x: 4, y: 10 }, { x: 0, y: 10 }];
    assert.equal(A.hasLineOfSight(1, 9, 9, 1, L), false);
    assert.equal(A.hasLineOfSight(1, 1, 9, 1, L), true);
});

const ceiling = { Sensitivity: 86, Taps: '8', ProgramPower: 30, FormFactor: 'ceiling', Profiles: { broadband: 150 }, Specs: [] };
const spk = { x: 0, y: 0, tap: 8, mode: 'high-z', enabled: true };

test('至近距離でも電力項を含み、距離下限 0.1m 付近で不連続にならない', () => {
    // 取付高 1.25m・耳高 1.2m(鉛直差 0.05m)。水平 0.086m / 0.087m で 3D 距離は 0.0995m / 0.1003m
    const a = A.getContribution(spk, ceiling, 0.086, 0, 1.25, 1.2);
    const b = A.getContribution(spk, ceiling, 0.087, 0, 1.25, 1.2);
    assert.ok(Number.isFinite(a) && Math.abs(a - b) < 0.5, `${a} vs ${b}`);
    // 電力項(10log10(8W) ≒ 9dB)が入っていること: 感度86 + 9 + 20(距離0.1m) - 指向性損失 ≒ 111
    assert.ok(a > 105, `${a}`);
});

test('DI があれば天井スピーカーのビーム角を導出し、無ければ Profiles を使う', () => {
    assert.equal(A.getCeilingBeam(ceiling, 'broadband'), 150);
    const withDi = { ...ceiling, Specs: [{ start: 0, end: 99999, di: 6, sens: 0 }] };
    const beam = A.getCeilingBeam(withDi, 'broadband');
    const q = Math.pow(10, 0.6);
    close(beam, 2 * Math.acos(1 - 2 / q) * 180 / Math.PI);
});

test('無効化されたスピーカー・電力0は -Infinity', () => {
    assert.equal(A.getContribution({ ...spk, enabled: false }, ceiling, 1, 0, 2.7, 1.2), -Infinity);
    assert.equal(A.getContribution({ ...spk, tap: 0 }, ceiling, 1, 0, 2.7, 1.2), -Infinity);
});

test('getCoverageRadius: 取付高に比例し、公称指向角が広いほど半径は大きい', () => {
    close(A.getCoverageRadius(110, 3) / A.getCoverageRadius(110, 1.5), 2);
    assert.ok(A.getCoverageRadius(150, 1.5) > A.getCoverageRadius(90, 1.5));
    assert.equal(A.getCoverageRadius(110, 0), 0);
    assert.equal(A.getCoverageRadius(110, -1), 0);
});

test('getCoverageRadius: 距離減衰を含むため、公称半角の tan より小さい(Yamaha: 有効角は公称の約0.7〜0.8倍)', () => {
    const h = 1.5;
    const ratio = A.getCoverageRadius(90, h) / (h * Math.tan(45 * Math.PI / 180));
    assert.ok(ratio > 0.6 && ratio < 0.9, `${ratio}`);
});

const boxModel = {
    Type: 'full-range', FormFactor: 'box', Sensitivity: 86, ProgramPower: 1,
    H_Beam: 120, V_Beam: 90, Profiles: { broadband: 120, f1k: 105, f2k: 90, f4k: 45 }
};
const boxSpeaker = { x: 0, y: 0, tx: Math.sqrt(3), ty: 0 };

test('ボックス型サブウーファーは保存済みの水平・垂直角度によらず 180 度で計算する', () => {
    const m = { ...boxModel, Type: 'subwoofer' };
    assert.deepEqual(A.getBoxBeam(m), { hBeam: 180, vBeam: 180 });
    // 耳高と取付高が等しいので、点 (1, 1) は水平方向に 45 度、距離は √2 m。
    const horizontal = A.getContribution(boxSpeaker, m, 1, 1, 1.2, 1.2);
    close(horizontal, 86 - 20 * Math.log10(Math.SQRT2) - 1.5);
    // 高さの差 1 m で、軸は下向き 30 度、受聴点は 60 度。垂直方向の差は 30 度。
    const vertical = A.getContribution(boxSpeaker, m, 1 / Math.sqrt(3), 0, 2, 1);
    close(vertical, 86 - 20 * Math.log10(2 / Math.sqrt(3)) - 2 / 3);
    assert.equal(A.getContribution(boxSpeaker, m, -1, 0, 1.2, 1.2), -Infinity);
});

test('ボックス型サブウーファーは周波数別 Profiles をすべて 180 度とし、DI 補正を適用する', () => {
    const subwoofer = { ...boxModel, Type: 'subwoofer' };
    const withDi = { ...subwoofer, Specs: [{ start: 0, end: 4000, di: 10 * Math.log10(4) }] };
    for (const freq of ['broadband', 'f1k', 'f2k', 'f4k']) {
        assert.deepEqual(A.getBoxBeam(subwoofer, freq), { hBeam: 180, vBeam: 180 });
        // 公称 Q=1、DI から求めた Q=4 なので両軸の角度は半分になる。
        const { hBeam, vBeam } = A.getBoxBeam(withDi, freq);
        close(hBeam, 90);
        close(vBeam, 90);
        close(A.getContribution(boxSpeaker, withDi, 1, 1, 1.2, 1.2, freq),
            86 - 20 * Math.log10(Math.SQRT2) - 6);
    }
});

test('ボックス型フルレンジの SPL は周波数比と DI の従来の定義に従う', () => {
    const rad = Math.PI / 12;
    const x = 2 * Math.cos(rad);
    const y = 2 * Math.sin(rad);
    // 2 kHz の周波数比は 90/120。水平角は 90 度なので、軸外 15 度の損失は 6/9 dB。
    assert.deepEqual(A.getBoxBeam(boxModel, 'f2k'), { hBeam: 90, vBeam: 67.5 });
    close(A.getContribution(boxSpeaker, boxModel, x, y, 1.2, 1.2, 'f2k'),
        86 - 20 * Math.log10(2) - 2 / 3);

    const withDi = { ...boxModel, Specs: [{ start: 1800, end: 2200, di: 10 * Math.log10(12), sens: 2 }] };
    // 公称 Q=3、目標 Q=12。周波数補正後の角度をさらに半分にし、感度に 2 dB を足す。
    const { hBeam, vBeam } = A.getBoxBeam(withDi, 'f2k');
    close(hBeam, 45);
    close(vBeam, 33.75);
    close(A.getContribution(boxSpeaker, withDi, x, y, 1.2, 1.2, 'f2k'),
        88 - 20 * Math.log10(2) - 8 / 3);
});

test('型を戻す際に元の角度を使えるよう、モデルと Profiles を保持する', () => {
    const original = { ...boxModel, Type: 'subwoofer' };
    const m = Object.freeze({ ...original, Profiles: Object.freeze({ ...original.Profiles }) });
    A.getBoxBeam(m, 'f2k');
    A.getContribution(boxSpeaker, m, 1, 1, 1.2, 1.2, 'f2k');
    assert.deepEqual(m, original);
    assert.deepEqual(A.getBoxBeam({ ...m, Type: 'full-range' }, 'f2k'), { hBeam: 90, vBeam: 67.5 });
});

test('天井型サブウーファーは周波数別 Profiles を使う', () => {
    const m = { ...boxModel, FormFactor: 'ceiling', Type: 'subwoofer', Profiles: { broadband: 120, f2k: 60 } };
    assert.equal(A.getCeilingBeam(m, 'f2k'), 60);
    close(A.getContribution(boxSpeaker, m, 1, 0, 2, 1, 'f2k'), 86 - 20 * Math.log10(Math.SQRT2) - 13.5);
});
