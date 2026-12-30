// 読み込んだプロジェクト JSON を、アプリが前提とする形に整える。
// 手編集・破損・旧バージョンのファイルでも画面が落ちたり無限ループしたりしないことが目的。
import { Acoustics } from '../acoustics.js';
import { effectiveCeilingHeight } from './mountHeight.js';

const MOUNT_HEIGHT_TOLERANCE = 1e-9;

const makeId = (prefix) =>
    prefix + (typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : Math.random().toString(36).substring(2, 15) + '-' + Date.now().toString(36));

// 座標の許容範囲(m)。桁あふれや、グリッド刻みが座標に吸収されて描画ループが進まなくなるのを防ぐ
const MAX_COORD = 100000;

// 有限かつ許容範囲内の数値だけを受け付ける(parseFloat('Infinity') や NaN、極端な値を弾く)
const fin = (v, fallback) => {
    const n = parseFloat(v);
    return Number.isFinite(n) && Math.abs(n) <= MAX_COORD ? n : fallback;
};

// null / true / 空文字は Number() で 0 や 1 になってしまうため、数値か数値文字列だけを受け付ける
const isCoord = (c) =>
    (typeof c === 'number' || (typeof c === 'string' && c.trim() !== '')) &&
    Number.isFinite(Number(c)) && Math.abs(Number(c)) <= MAX_COORD;

const isValidVertex = (v) => !!v && typeof v === 'object' && isCoord(v.x) && isCoord(v.y);

// 画面に出す文字。オブジェクトなどをそのまま渡すと React が落ちるため、文字列か数値だけを受け付ける
const text = (v, fallback) => (typeof v === 'string' && v !== '') || Number.isFinite(v) ? String(v) : fallback;

// 空欄(null)を許す数値。空欄は「既定値を使う」という利用者の指定なので残す
const finOrNull = (v) => fin(v, null);

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

const inRange = (v, min, max, fallback) => {
    const n = fin(v, fallback);
    return n >= min && n <= max ? n : fallback;
};

// 表示範囲。min / max のどちらかが数値でなければ空欄にする(空欄は、描画側で既定値になる)
const range = (v, fallback) => isObject(v) ? { min: finOrNull(v.min), max: finOrNull(v.max) } : fallback;

// 無い・使えない・ほかの要素と重複している id を付け直す(重複すると、選択や編集が別の要素にも効いてしまう)
const ensureIds = (items, prefix) => {
    const seen = new Set();
    items.forEach(o => {
        const usable = (typeof o.id === 'string' && o.id !== '') || Number.isFinite(o.id);
        if (!usable || seen.has(String(o.id))) o.id = makeId(prefix);
        seen.add(String(o.id));
    });
};

const FREQUENCIES = ['broadband', 'f1k', 'f2k', 'f4k'];

// 機種の仕様。計算や表示が前提とする型に揃える(Taps は split、Specs は find を使う)
const sanitizeSpec = (m) => {
    const bounds = (v, min, max) => ({ min: fin(v?.min, 0) || min, max: fin(v?.max, 0) || max });
    const profiles = {};
    if (isObject(m.Profiles)) {
        for (const [k, v] of Object.entries(m.Profiles)) if (Number.isFinite(parseFloat(v))) profiles[k] = fin(v, 0);
    }
    return {
        ...m,
        Model: text(m.Model, ''),
        Type: text(m.Type, 'full-range'),
        FormFactor: text(m.FormFactor, 'ceiling'),
        Sensitivity: fin(m.Sensitivity, 0),
        Taps: text(m.Taps, ''),
        MaxPower: fin(m.MaxPower, 0),
        ProgramPower: fin(m.ProgramPower, 0),
        FreqResponse: bounds(m.FreqResponse, 80, 16000),
        FreqRange: bounds(m.FreqRange, 60, 20000),
        Profiles: profiles,
        H_Beam: fin(m.H_Beam, 0),
        V_Beam: fin(m.V_Beam, 0),
        Specs: (Array.isArray(m.Specs) ? m.Specs : []).filter(isObject)
            .map(b => ({ ...b, start: fin(b.start, 0), end: fin(b.end, 0), di: fin(b.di, 0), sens: fin(b.sens, 0) })),
        url: text(m.url, '')
    };
};

export const createDefaultZone = (id = makeId('z-')) => ({
    id, name: 'Zone 1', x: 0, y: 0, width: 10, depth: 10, height: 2.7, earLevel: 1.2,
    vertices: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
});

export const validateAndSanitizeProject = (data) => {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('Invalid project format: not an object');
    }
    data.projectName = text(data.projectName, 'Loaded Project');

    // --- Zones ---
    if (!Array.isArray(data.zones)) data.zones = [];
    data.zones = data.zones.filter(isObject);
    ensureIds(data.zones, 'z-loaded-');
    data.zones.forEach((z, i) => {
        z.name = text(z.name, `Zone ${i + 1}`);
        z.height = fin(z.height, 3.0);
        z.earLevel = fin(z.earLevel, 1.2);
        // 頂点が3未満、または1つでも不正(null・非有限)だと多角形にならないため、矩形で作り直す
        const ok = Array.isArray(z.vertices) && z.vertices.length >= 3 && z.vertices.every(isValidVertex);
        if (ok) {
            z.vertices = z.vertices.map(v => ({ x: Number(v.x), y: Number(v.y) }));
        } else {
            const zx = fin(z.x, 0);
            const zy = fin(z.y, 0);
            const zw = fin(z.width, 10) > 0 ? fin(z.width, 10) : 10;
            const zd = fin(z.depth, 10) > 0 ? fin(z.depth, 10) : 10;
            z.vertices = [{ x: zx, y: zy }, { x: zx + zw, y: zy }, { x: zx + zw, y: zy + zd }, { x: zx, y: zy + zd }];
        }
    });
    // ゾーンが無いと probeValue / Canvas が未定義参照で落ちるため、最低1件を保証する
    if (data.zones.length === 0) data.zones.push(createDefaultZone());

    // --- Speakers ---
    if (!Array.isArray(data.speakers)) data.speakers = [];
    data.speakers = data.speakers.filter(isObject);
    ensureIds(data.speakers, 's-loaded-');
    data.speakers.forEach((s) => {
        s.model = text(s.model, '');
        s.x = fin(s.x, 0);
        s.y = fin(s.y, 0);
        s.z = finOrNull(s.z);
        // 旧形式では配置時の天井高がそのまま保存されていた。所属ゾーンの天井と一致する値を追従に戻す。
        const speakerZone = Acoustics.findZoneAt(s.x, s.y, data.zones);
        if (s.z !== null && speakerZone && Math.abs(s.z - effectiveCeilingHeight(speakerZone.height)) <= MOUNT_HEIGHT_TOLERANCE) {
            s.z = null;
        }
        // ボックス型の向き。無ければ、新しく置いたときと同じ向き(右へ2m)にする
        s.tx = fin(s.tx, s.x + 2);
        s.ty = fin(s.ty, s.y);
        s.tap = fin(s.tap, 0);
        s.lowZPower = finOrNull(s.lowZPower);
        s.mode = s.mode === 'low-z' ? 'low-z' : 'high-z';
        s.enabled = s.enabled !== false;
    });

    // --- Probes ---
    if (!Array.isArray(data.probes)) data.probes = [];
    data.probes = data.probes.filter(isObject);
    ensureIds(data.probes, 'p-loaded-');
    data.probes.forEach((p) => {
        p.name = text(p.name, 'Measure');
        p.x = fin(p.x, 0);
        p.y = fin(p.y, 0);
    });
    // probeValue は probes[0] を前提とするため、最低1件を保証する
    if (data.probes.length === 0) data.probes.push({ id: 'p1', name: 'Measure', x: 5, y: 5 });

    data.library = (Array.isArray(data.library) ? data.library : [])
        .filter(isObject).map(sanitizeSpec).filter(m => m.Model.trim() !== '');

    data.blueprintUrl = typeof data.blueprintUrl === 'string' && data.blueprintUrl !== '' ? data.blueprintUrl : null;
    // 縮尺と拡大率は 0 や負だと座標を計算できない。拡大率の範囲は Canvas のホイール操作と同じ
    data.pixelsPerMeter = inRange(data.pixelsPerMeter, 0.001, MAX_COORD, 50);
    data.zoom = inRange(data.zoom, 0.1, 10, 0.8);
    data.heatmapRange = range(data.heatmapRange, { min: 60, max: 100 });
    data.snrRange = range(data.snrRange, { min: 5, max: 40 });

    data.ambientNoise = fin(data.ambientNoise, 40);
    const gs = fin(data.gridSize, 0.2);
    data.gridSize = gs > 0 ? gs : 0.2;
    data.frequency = FREQUENCIES.includes(data.frequency) ? data.frequency : 'broadband';
    data.showHeatmap = data.showHeatmap !== false;
    return data;
};
