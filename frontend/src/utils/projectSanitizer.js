// 読み込んだプロジェクト JSON を、アプリが前提とする形に整える。
// 手編集・破損・旧バージョンのファイルでも画面が落ちたり無限ループしたりしないことが目的。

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

export const createDefaultZone = (id = makeId('z-')) => ({
    id, name: 'Zone 1', x: 0, y: 0, width: 10, depth: 10, height: 2.7, earLevel: 1.2,
    vertices: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
});

export const validateAndSanitizeProject = (data) => {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('Invalid project format: not an object');
    }
    if (!data.projectName) {
        data.projectName = 'Loaded Project';
    }

    // --- Zones ---
    if (!Array.isArray(data.zones)) data.zones = [];
    data.zones = data.zones.filter(z => z && typeof z === 'object');
    data.zones.forEach((z, i) => {
        if (!z.id) z.id = makeId('z-loaded-');
        if (!z.name) z.name = `Zone ${i + 1}`;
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
    data.speakers = data.speakers.filter(s => s && typeof s === 'object');
    data.speakers.forEach((s) => {
        if (!s.id) s.id = makeId('s-loaded-');
        s.x = fin(s.x, 0);
        s.y = fin(s.y, 0);
        s.enabled = s.enabled !== false;
    });

    // --- Probes ---
    if (!Array.isArray(data.probes)) data.probes = [];
    data.probes = data.probes.filter(p => p && typeof p === 'object');
    data.probes.forEach((p) => {
        if (!p.id) p.id = makeId('p-loaded-');
        p.x = fin(p.x, 0);
        p.y = fin(p.y, 0);
    });
    // probeValue は probes[0] を前提とするため、最低1件を保証する
    if (data.probes.length === 0) data.probes.push({ id: 'p1', name: 'Measure', x: 5, y: 5 });

    if (!Array.isArray(data.library)) data.library = [];

    data.ambientNoise = fin(data.ambientNoise, 40);
    const gs = fin(data.gridSize, 0.2);
    data.gridSize = gs > 0 ? gs : 0.2;
    data.frequency = data.frequency || 'broadband';
    data.showHeatmap = data.showHeatmap !== false;
    return data;
};
