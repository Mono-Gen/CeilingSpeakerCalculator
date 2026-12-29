// 天井スピーカーの自動配置エンジン(純粋関数。UI・React に依存しない)。
//
// 仕様の出所: Yamaha CISSCA(Commercial Installation Solutions Speaker Calculator)の配置パターン。
//   - カバーエリア = 受音面で軸上より 6dB 落ちる範囲(半径 r)。Acoustics.getCoverageRadius と同じ定義。
//   - Edge-to-Edge = 隣接するカバー円同士を接させる(中心間距離 2r)。
//   - 1.4x / 2.0x Edge-to-Edge = Edge-to-Edge の間隔の 1.4 倍 / 2.0 倍(線形倍率)。
//   - Maximum Overlap = 一方の -6dB 点を、隣のスピーカーの軸に合わせる(間隔 r)。
//   ※ Yamaha の Minimum Overlap は間隔の数値が示されておらず根拠が薄いため、実装していない。
import { Acoustics } from '../acoustics.js';

export const LAYOUT_MODES = ['x2', 'x1.4', 'e2e', 'maxOverlap'];
export const LAYOUT_PATTERNS = ['square', 'staggered'];

// 1 回の生成で許容する最大台数(誤入力で巨大な配置を作ってフリーズしないための上限)
export const MAX_AUTO_SPEAKERS = 500;

// これより小さい入力は、1cm への丸めで室外配置・重複が起きるため拒否する
const MIN_RADIUS = 0.05;
const MIN_ZONE_DIM = 0.1;
// 取付高と耳高の差がこれ未満だと、SPL 計算側の距離下限(0.1m)の影響で半径が定義とずれる
export const MIN_THROW_HEIGHT = 0.3;
// 評価(evaluateLayout)の計算量の上限(受聴点数 × スピーカー数)。大きな部屋で UI が止まらないようにする
const EVAL_BUDGET = 1.5e6;
// 遮蔽による無音域の検出に使う標本点数の目安(距離判定は軽いので多めに取る)
const SHADOW_SAMPLE_BUDGET = 60000;
// 浮動小数点の誤差(回転後の壁距離の厳密比較などで、境界上の点が落ちるのを防ぐ)
const EPS = 1e-9;

/**
 * 格子の目標間隔 s(同じ行で隣り合うスピーカーの中心間距離)を、半径 r の倍率で返す。
 */
export const spacingCoefficient = (mode) => {
    switch (mode) {
        case 'x2': return 4;
        case 'x1.4': return 2.8;
        case 'e2e': return 2;
        case 'maxOverlap': return 1;
        default: return null;
    }
};

const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

// 自動配置の対象にできる機種(天井埋込のフルレンジ)。壁掛(box)は軸の向きの設計が要るため対象外、
// サブウーファーは指向性が 180° でカバー半径の考え方が当てはまらないため対象外。
export const isAutoLayoutModel = (m) => !!m && m.FormFactor !== 'box' && m.Type !== 'subwoofer';

/**
 * 機種とゾーンから、自動配置に使う -6dB 半径(m)を求める。
 * @returns {{radius:number, throwHeight:number, beam:number} | {error:string}}
 */
export const computeAutoRadius = (model, zone, frequency = 'broadband') => {
    if (!isAutoLayoutModel(model)) return { error: 'unsupported-model' };
    const throwHeight = parseFloat(zone?.height) - parseFloat(zone?.earLevel);
    // 減算の丸め誤差(1.4-1.1 = 0.2999…)で、ちょうど 30cm が拒否されないよう許容を入れる
    if (!Number.isFinite(throwHeight) || throwHeight < MIN_THROW_HEIGHT - 1e-9) return { error: 'invalid-height' };
    const beam = Acoustics.getCeilingBeam(model, frequency);
    const radius = Acoustics.getCoverageRadius(beam, throwHeight);
    if (!Number.isFinite(radius) || radius <= 0) return { error: 'invalid-radius' };
    return { radius, throwHeight, beam };
};

// 点から線分までの最短距離
const distToSegment = (px, py, a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return dist(px, py, a.x, a.y);
    const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len2));
    return dist(px, py, a.x + t * dx, a.y + t * dy);
};

// 点から多角形の壁(全ての辺)までの最短距離
export const distToWalls = (px, py, poly) => {
    let best = Infinity;
    for (let i = 0; i < poly.length; i++) {
        best = Math.min(best, distToSegment(px, py, poly[i], poly[(i + 1) % poly.length]));
    }
    return best;
};

const rotate = (x, y, rad) => ({
    x: x * Math.cos(rad) - y * Math.sin(rad),
    y: x * Math.sin(rad) + y * Math.cos(rad)
});

// 最長辺の向きを求め、(-45°, 45°] に畳む。矩形ならちょうど 0° になり、軸平行の格子になる。
const dominantAngle = (poly) => {
    let longest = 0, angle = 0;
    for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        const len = dist(a.x, a.y, b.x, b.y);
        if (len > longest) { longest = len; angle = Math.atan2(b.y - a.y, b.x - a.x); }
    }
    let deg = (angle * 180 / Math.PI) % 90;
    if (deg > 45) deg -= 90;
    if (deg <= -45) deg += 90;
    return deg * Math.PI / 180;
};

// 凹多角形か(外積の符号が途中で反転するか)
const isConcave = (poly) => {
    let sign = 0;
    for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length], c = poly[(i + 2) % poly.length];
        const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
        if (Math.abs(cross) < 1e-12) continue;
        const s = cross > 0 ? 1 : -1;
        if (sign !== 0 && s !== sign) return true;
        sign = s;
    }
    return false;
};

const roundTo = (v, digits) => { const k = 10 ** digits; return Math.round(v * k) / k; };

/**
 * ゾーン(多角形)に天井スピーカーを自動配置する。
 *
 * @param {{x:number,y:number}[]} vertices ゾーンの頂点(m)
 * @param {{radius:number, mode?:string, pattern?:string, minClearance?:number, maxSpeakers?:number}} opts
 *   radius: 受音面で -6dB となる半径(m)。Acoustics.getCoverageRadius で求める。
 * @returns {{points:{x:number,y:number}[], spacing:number, radius:number, columns:number, rows:number, clearance:number}
 *          | {error:string}}
 */
export const generateLayout = (vertices, opts = {}) => {
    const { radius, mode = 'e2e', pattern = 'square', minClearance = 0.3, maxSpeakers = MAX_AUTO_SPEAKERS } = opts;

    if (!Array.isArray(vertices) || vertices.length < 3 ||
        !vertices.every(v => v && Number.isFinite(v.x) && Number.isFinite(v.y))) {
        return { error: 'invalid-zone' };
    }
    if (!Number.isFinite(radius) || radius < MIN_RADIUS) return { error: 'invalid-radius' };
    const coef = spacingCoefficient(mode);
    if (coef === null || !LAYOUT_PATTERNS.includes(pattern)) return { error: 'invalid-option' };

    const s = coef * radius;
    const angle = dominantAngle(vertices);
    const poly = vertices.map(v => rotate(v.x, v.y, -angle));
    const xs = poly.map(v => v.x), ys = poly.map(v => v.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const L = maxX - minX, H = maxY - minY;
    if (!(L >= MIN_ZONE_DIM) || !(H >= MIN_ZONE_DIM)) return { error: 'invalid-zone' };

    const staggered = pattern === 'staggered';
    const rowTarget = staggered ? s * Math.sqrt(3) / 2 : s;
    // 各軸で、目標間隔を超えない最小の分割数にする(実ピッチ <= 目標間隔なので、密度の保証が崩れない)
    const nx = Math.max(1, Math.ceil(L / s - 1e-9));
    const ny = Math.max(1, Math.ceil(H / rowTarget - 1e-9));
    if (nx * ny > maxSpeakers * 4) return { error: 'too-many' };
    const px = L / nx, py = H / ny;
    // 狭い部屋でも全点が弾かれないよう、壁からの最小距離は間隔に応じて小さくする
    const clear = Math.min(minClearance, px / 4, py / 4);

    const inside = (x, y) => Acoustics.isPointInPolygon(x, y, poly);
    const usable = (x, y) => inside(x, y) && distToWalls(x, y, poly) >= clear - EPS;
    const pts = [];
    const dropped = []; // 壁の外・壁際すぎて捨てた格子セル(中心とセルの範囲)
    for (let i = 0; i < ny; i++) {
        for (let j = 0; j < nx; j++) {
            // 千鳥は行ごとに 1/4・3/4 ピッチずらす(行内の間隔は px、隣の行とは半ピッチずれる)
            const x = minX + (staggered ? (j + (i % 2 === 0 ? 0.25 : 0.75)) : (j + 0.5)) * px;
            const y = minY + (i + 0.5) * py;
            if (usable(x, y)) pts.push({ x, y });
            else dropped.push({ x, y });
        }
    }

    // 補充A: 捨てたセルに多角形がまだ残っていれば、そのセル内で中心に最も近い有効点へ 1 台補う(L字の角など)。
    // 距離の閾値で「未カバー」を判定すると、千鳥の角(最遠 約0.87s)などを誤って補うため、
    // 格子から実際に欠けたセルだけを対象にする。細すぎて有効点が無い残り、既に近くにスピーカーがある残りは補わない。
    const cellMin = Math.min(px, py);
    for (const c of dropped) {
        let best = null, bestD = Infinity;
        const steps = 6;
        for (let a = 0; a <= steps; a++) {
            for (let b = 0; b <= steps; b++) {
                const x = c.x + (a / steps - 0.5) * px;
                const y = c.y + (b / steps - 0.5) * py;
                if (!usable(x, y)) continue;
                const d = dist(x, y, c.x, c.y);
                if (d < bestD) { bestD = d; best = { x, y }; }
            }
        }
        if (!best) continue;
        const nearest = pts.reduce((m, p) => Math.min(m, dist(best.x, best.y, p.x, p.y)), Infinity);
        if (nearest > 0.6 * cellMin) pts.push(best);
    }

    // 補充B: 凹形状(L字・コの字)では、壁に遮られて、どのスピーカーからも見通せない領域ができる。
    // 「距離 1.5s 以内で見通せるスピーカーが無い点」を標本点で探し、その点を見通せる最寄りの有効点へ 1 台ずつ補う。
    // 1.5s は格子由来の遠さ(最大でも約 s)より十分大きく、凸形状では何も補わない。
    // 標本は格子状に加えて、全ての壁の内側すぐ(0.15m)にも取り、刻みより細い枝・通路も拾えるようにする。
    if (isConcave(poly)) {
        const reach = 1.5 * s;
        const cs = Math.max(0.1, Math.sqrt((L * H) / SHADOW_SAMPLE_BUDGET));
        const samples = [];
        const addSample = (x, y) => {
            if (inside(x, y)) samples.push({ x, y, ok: distToWalls(x, y, poly) >= clear - EPS, covered: false });
        };
        for (let x = minX + cs / 2; x <= maxX; x += cs) for (let y = minY + cs / 2; y <= maxY; y += cs) addSample(x, y);
        const off = 0.15;
        for (let i = 0; i < poly.length; i++) {
            const a = poly[i], b = poly[(i + 1) % poly.length];
            const len = dist(a.x, a.y, b.x, b.y);
            if (len === 0) continue;
            const nxv = -(b.y - a.y) / len, nyv = (b.x - a.x) / len; // 辺の法線
            const n = Math.max(1, Math.ceil(len / cs));
            for (let k = 0; k <= n; k++) {
                const t = k / n;
                const ex = a.x + (b.x - a.x) * t, ey = a.y + (b.y - a.y) * t;
                // 内側の向きだけを採用する
                if (inside(ex + nxv * off, ey + nyv * off)) addSample(ex + nxv * off, ey + nyv * off);
                else addSample(ex - nxv * off, ey - nyv * off);
            }
        }
        const sees = (p, q) => dist(p.x, p.y, q.x, q.y) <= reach && Acoustics.hasLineOfSight(p.x, p.y, q.x, q.y, poly);
        for (const sp of samples) sp.covered = pts.some(p => sees(p, sp));

        let guard = 0;
        while (guard++ < maxSpeakers) {
            const u = samples.find(sp => !sp.covered);
            if (!u) break;
            // u を見通せて壁から離れている最寄りの標本点に置く。無ければ(細い通路など)u 自身に置く。
            let best = null, bestD = Infinity;
            for (const c of samples) {
                if (!c.ok) continue;
                const d = dist(c.x, c.y, u.x, u.y);
                if (d < bestD && d <= reach && Acoustics.hasLineOfSight(c.x, c.y, u.x, u.y, poly)) { bestD = d; best = c; }
            }
            const placed = { x: (best || u).x, y: (best || u).y };
            pts.push(placed);
            for (const sp of samples) if (!sp.covered && sees(placed, sp)) sp.covered = true;
            u.covered = true; // 念のため(閾値ぎりぎりで u 自身が覆われない場合の無限ループ防止)
        }
    }

    // 部屋が小さすぎて 1 台も置けなかった場合は、壁から最も遠い点に 1 台置く
    if (pts.length === 0) {
        let best = null, bestW = -1;
        const steps = 40;
        for (let a = 0; a <= steps; a++) {
            for (let b = 0; b <= steps; b++) {
                const x = minX + (a / steps) * L, y = minY + (b / steps) * H;
                if (!inside(x, y)) continue;
                const w = distToWalls(x, y, poly);
                if (w > bestW) { bestW = w; best = { x, y }; }
            }
        }
        if (!best) return { error: 'invalid-zone' };
        pts.push(best);
    }

    if (pts.length > maxSpeakers) return { error: 'too-many' };

    // 元の座標系へ戻し、1cm に丸める。丸めで壁の外に出る場合は、より細かい桁(0.1mm)、それでも外なら丸めない。
    // 並びは上から下・左から右で安定させる(同じ入力は同じ結果)。
    const points = pts
        .map(p => rotate(p.x, p.y, angle))
        .map(p => {
            for (const digits of [2, 4]) {
                const q = { x: roundTo(p.x, digits), y: roundTo(p.y, digits) };
                if (Acoustics.isPointInPolygon(q.x, q.y, vertices)) return q;
            }
            return p;
        })
        .sort((a, b) => (a.y - b.y) || (a.x - b.x));

    return { points, spacing: s, radius, columns: nx, rows: ny, clearance: clear };
};

/**
 * 再生成時に残すスピーカーを決め、新しい配置と結合する。
 *  - 同じゾーンの自動配置分は必ず置き換える。
 *  - 手動配置分(auto でないもの)は、replaceManual のときだけ、このゾーン内にあるものを置き換える。
 *  - 他のゾーンの自動配置分は、位置が重なっていても触らない。
 */
export const mergeAutoLayout = (speakers, placed, zone, zoneId, replaceManual) => {
    const keep = speakers.filter(s => {
        if (s.auto) return s.autoZone !== zoneId;
        if (replaceManual && Acoustics.isPointInPolygon(s.x, s.y, zone.vertices)) return false;
        return true;
    });
    return [...keep, ...placed];
};

// 多角形の内側の点を1つ返す。頂点の高さの間に水平線を引き、内側になる最も長い区間の中央を使う。
const interiorPoint = (vertices) => {
    const ys = [...new Set(vertices.map(v => v.y))].sort((a, b) => a - b);
    let best = null, bestLen = 0;
    for (let k = 0; k + 1 < ys.length; k++) {
        const y = (ys[k] + ys[k + 1]) / 2;
        const cross = [];
        for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
            const a = vertices[j], b = vertices[i];
            if ((a.y > y) !== (b.y > y)) cross.push(a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y));
        }
        cross.sort((a, b) => a - b);
        for (let i = 0; i + 1 < cross.length; i += 2) {
            const len = cross[i + 1] - cross[i];
            if (len > bestLen) { bestLen = len; best = { x: (cross[i] + cross[i + 1]) / 2, y }; }
        }
    }
    return best;
};

/**
 * 配置の品質を、アプリ本体の計算エンジン(getContribution + 壁による遮蔽)で評価する。
 * 空間標準偏差・P95-P05・カバー率(遮蔽を考慮)・無音域の割合で、モード比較や回帰テストに使える。
 * 計算量(受聴点数 × スピーカー数)は必ず budget 以下になるよう、刻みを自動で粗くする。
 *
 * @param {object} p
 * @param {{x:number,y:number}[]} p.vertices ゾーンの頂点
 * @param {object[]} p.speakers プロジェクトのスピーカーオブジェクト(model, x, y, tap ...)
 * @param {object[]} p.library スピーカーライブラリ
 * @param {number} p.height 天井高(m) / p.earLevel 耳の高さ(m)
 */
export const evaluateLayout = ({ vertices, speakers, library, height, earLevel, step = 0.25, frequency = 'broadband', radius = null, budget = EVAL_BUDGET }) => {
    const xs = vertices.map(v => v.x), ys = vertices.map(v => v.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const bw = maxX - minX, bh = maxY - minY;
    const n = Math.max(1, speakers.length);

    // 各軸の標本数は整数に切り上がるため、面積だけで刻みを決めると上限を超える。実際の標本数で確かめて粗くする。
    const axisCount = (len, e) => Math.max(1, Math.ceil(len / e - 1e-9));
    let eff = Math.max(step, Math.sqrt((bw * bh * n) / budget));
    for (let i = 0; i < 200 && axisCount(bw, eff) * axisCount(bh, eff) * n > budget; i++) eff *= 1.1;

    // 各軸を等分した升目の中心を標本にする。刻みより狭い軸でも必ず 1 列は取れ、どの標本も同じ面積を代表する。
    const cols = axisCount(bw, eff), rows = axisCount(bh, eff);
    const points = [];
    for (let i = 0; i < cols; i++) {
        const x = minX + (i + 0.5) * bw / cols;
        for (let j = 0; j < rows; j++) {
            const y = minY + (j + 0.5) * bh / rows;
            if (Acoustics.isPointInPolygon(x, y, vertices)) points.push({ x, y });
        }
    }
    // 多角形が升目の間に収まり、標本が 1 点も取れない場合は、内側の 1 点を使う
    if (points.length === 0) {
        const p = interiorPoint(vertices);
        if (p) points.push(p);
    }

    const active = speakers.filter(s => s.enabled !== false);
    const levels = [];
    let covered = 0;
    for (const { x, y } of points) {
        let anyCovers = false;
        const spls = speakers.map(s => {
            if (s.enabled === false) return -Infinity;
            if (!Acoustics.hasLineOfSight(s.x, s.y, x, y, vertices)) return -Infinity;
            if (radius !== null && dist(s.x, s.y, x, y) <= radius) anyCovers = true;
            const m = library.find(l => l.Model === s.model);
            return Acoustics.getContribution(s, m, x, y, height, earLevel, frequency);
        });
        levels.push(Acoustics.sumSPL(spls));
        if (anyCovers) covered++;
    }
    const total = levels.length;
    const finite = levels.filter(isFinite).sort((a, b) => a - b);
    const m = finite.length;
    const silent = total > 0 ? (total - m) / total : 0;
    const base = { count: active.length, samples: total, evaluations: total * speakers.length, step: eff, silent };
    if (m === 0) return { ...base, mean: -Infinity, stdDev: Infinity, spread90: Infinity, coverage: 0 };
    const mean = finite.reduce((a, v) => a + v, 0) / m;
    const stdDev = Math.sqrt(finite.reduce((a, v) => a + (v - mean) ** 2, 0) / m);
    const p05 = finite[Math.floor(m * 0.05)], p95 = finite[Math.min(m - 1, Math.floor(m * 0.95))];
    return {
        ...base,
        mean, stdDev,
        spread90: p95 - p05,
        // 壁に遮られず、-6dB 円(半径 radius)の中に入る面積の割合。遮蔽された点・無効なスピーカーは覆わないとみなす。
        coverage: radius !== null ? covered / total : null
    };
};
