// ヒートマップの升目の細かさを決める純粋関数。
// 升目の数は部屋の面積に比例するため、極端に広い部屋や壊れたファイルでは、描画が終わらず画面が固まる。
import { Acoustics } from '../acoustics.js';

export const MIN_STEP = 0.05;
// 壁の判定とは別に、升目1つごとにかかる手間(塗りつぶしなど)。壁との判定の回数に換算した目安
export const CELL_OVERHEAD = 40;
// 1回の描画で行う「升目 × (スピーカー × 壁 + 升目ごとの手間)」の上限(壁は内外判定の分も数える)。
// 目安: 50m×50m・スピーカー64台・4辺・20cm間隔(約1,900万)は粗くせずに描ける値。
export const DRAW_BUDGET = 2e7;
// 印刷は1回だけの描画なので、画面より細かくてよい
export const PRINT_BUDGET = 2e8;

/** ゾーン内で鳴っているスピーカー。ヒートマップの計算対象。 */
export const activeSpeakersIn = (zone, speakers) =>
    speakers.filter(s => s.enabled !== false && Acoustics.isPointInPolygon(s.x, s.y, zone.vertices));

const cellsIn = (bb, step) => (Math.floor((bb.maxX - bb.minX) / step) + 1) * (Math.floor((bb.maxY - bb.minY) / step) + 1);

/**
 * 計算量が上限に収まる、最も細かい升目の間隔(m)を返す。収まるなら、設定された間隔をそのまま使う。
 * @param {object[]} zones ゾーン
 * @param {object[]} speakers 全スピーカー
 * @param {number} gridSize 設定された間隔(m)
 * @param {number} budget 計算量の上限
 * @returns {{step: number, coarsened: boolean}}
 */
export const fitHeatmapStep = (zones, speakers, gridSize, budget = DRAW_BUDGET) => {
    const base = Math.max(MIN_STEP, gridSize);
    const loads = zones.map(z => ({
        bb: Acoustics.getBoundingBox(z.vertices),
        // 升目ごとの内外判定で1周、スピーカーごとの見通し判定で1周ずつ、全ての壁を調べる
        perCell: (activeSpeakersIn(z, speakers).length + 1) * z.vertices.length + CELL_OVERHEAD
    }));
    const cost = (step) => loads.reduce((sum, l) => sum + cellsIn(l.bb, step) * l.perCell, 0);
    const longest = loads.reduce((m, l) => Math.max(m, l.bb.maxX - l.bb.minX, l.bb.maxY - l.bb.minY), 0);

    let step = base;
    // 升目の数は間隔の2乗に反比例する。細長い部屋ではそれより減り方が遅いので、収まるまで繰り返す
    // (1ゾーン1升目になったら、それ以上は粗くできないので止める)
    for (let c = cost(step); c > budget && step <= longest; c = cost(step)) {
        step *= Math.max(1.02, Math.sqrt(c / budget));
    }
    return { step, coarsened: step > base };
};
