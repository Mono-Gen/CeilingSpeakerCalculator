// 元に戻す/やり直す(Undo/Redo)と、未保存判定のための履歴ロジック(純粋関数。React に依存しない)。
//
// 履歴は「プロジェクトの状態のスナップショット」を積む方式。更新は不変(イミュータブル)に行う前提で、
// スナップショット同士で中身(speakers 配列など)を共有でき、メモリはほとんど増えない。
// ※ 呼び出し側が配列・オブジェクトを直接書き換えると、スナップショットまで変わってしまう。必ずコピーして更新すること。

// 履歴に入れないキー。
//  - zoom: 画面の拡大率。拡大・パンで取り消し履歴が埋まるのを防ぐ。
//  - library: スピーカーライブラリ。ファイルとして別管理で、プロジェクトの編集ではない。
//  - _ts: 更新時刻の印。
export const IGNORED_KEYS = ['zoom', 'library', '_ts'];

export const HISTORY_LIMIT = 100;
// 同じ対象への連続した更新(数値入力の連続変更など)を 1 回の操作にまとめる時間窓
export const COALESCE_MS = 500;

export const snapshotOf = (project) => {
    const snap = {};
    for (const k of Object.keys(project)) if (!IGNORED_KEYS.includes(k)) snap[k] = project[k];
    return snap;
};

/**
 * スナップショットを現在のプロジェクトへ復元する。
 * 履歴の対象外のキー(zoom・library)は現在の値を保ち、スナップショットに無かったキーは取り除く
 * (たとえば、古いプロジェクトに無かった snrRange を後から編集したあと、元に戻すと消える)。
 */
export const restoreSnapshot = (current, snapshot) => {
    const next = {};
    for (const k of Object.keys(current)) if (IGNORED_KEYS.includes(k)) next[k] = current[k];
    return Object.assign(next, snapshot);
};

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// 構造として同じ値か(配列・入れ子のオブジェクトも中身で比べる。NaN 同士は同じとみなす)。
// updZone などが、値は同じなのに新しいオブジェクト・配列を作っても「変更なし」と判定できるようにする
// (たとえばゾーンの頂点を、動かして元の座標へ戻した場合)。
const deepEqual = (a, b) => {
    if (Object.is(a, b)) return true;
    if (Array.isArray(a) && Array.isArray(b)) {
        return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
    }
    if (isPlainObject(a) && isPlainObject(b)) {
        const ka = Object.keys(a), kb = Object.keys(b);
        return ka.length === kb.length && ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
    }
    return false;
};

// id を持つ要素の配列か。id が重複していると要素を一意に対応づけられないため、対象外にする。
const isIdArray = (a) => Array.isArray(a)
    && a.every(o => isPlainObject(o) && o.id !== undefined)
    && new Set(a.map(o => o.id)).size === a.length;

const changedProps = (p, o) =>
    [...new Set([...Object.keys(p), ...Object.keys(o)])].filter(k => !deepEqual(p[k], o[k])).sort();

// 変更の中身を表す文字列(変更なしなら null)。同じ対象への連続した操作かを見分けるのに使う。
//  - id を持つ要素の配列(speakers・zones・probes): どの要素のどのプロパティが変わったか
//  - 通常のオブジェクト(heatmapRange など): どのプロパティが変わったか(min と max は別の対象)
//  - それ以外: '*'
const describeChange = (a, b) => {
    if (deepEqual(a, b)) return null;
    if (isIdArray(a) && isIdArray(b)) {
        const ma = new Map(a.map(o => [o.id, o]));
        const mb = new Map(b.map(o => [o.id, o]));
        const parts = [];
        for (const [id, o] of mb) {
            const p = ma.get(id);
            if (!p) parts.push(`+${id}`);
            else if (!deepEqual(p, o)) parts.push(`~${id}[${changedProps(p, o)}]`);
        }
        for (const id of ma.keys()) if (!mb.has(id)) parts.push(`-${id}`);
        if (parts.length === 0) parts.push('order'); // 要素の集合は同じで、並びだけが変わった
        return parts.sort().join(',');
    }
    if (isPlainObject(a) && isPlainObject(b)) return `{${changedProps(a, b)}}`;
    return '*';
};

/** 履歴の対象となるキーごとの変更内容(変更のあったキーだけ)。 */
export const diffKeys = (prev, next) => {
    const out = [];
    for (const k of new Set([...Object.keys(prev), ...Object.keys(next)])) {
        if (IGNORED_KEYS.includes(k)) continue;
        const d = describeChange(prev[k], next[k]);
        if (d !== null) out.push(`${k}:${d}`);
    }
    return out.sort();
};

export const createHistory = () => ({ past: [], future: [], lastSig: null, lastTime: 0, gesture: null });

export const canUndo = (h) => h.past.length > 0;
export const canRedo = (h) => h.future.length > 0;

const pushPast = (h, prev, limit) => {
    const past = [...h.past, snapshotOf(prev)];
    if (past.length > limit) past.shift();
    return past;
};

/**
 * ジェスチャー(ドラッグなど、マウスを押してから離すまで)の開始。
 * 終了(endGesture)までの変更は、時間窓や変更対象に関係なく、全体で 1 回の操作になる。
 */
export const beginGesture = (h) => (h.gesture ? h : { ...h, gesture: { pushed: false } });

/** ジェスチャーの終了。次の変更は、別の操作として数える。 */
export const endGesture = (h) => (h.gesture ? { ...h, gesture: null, lastSig: null, lastTime: 0 } : h);

/**
 * 連続した更新のまとめを区切る(保存を始めたとき、保存時点へ確実に戻れるようにするため)。
 * ジェスチャーの途中なら、ジェスチャーは続けたまま、次の変更を新しい操作として数える。
 */
export const breakCoalescing = (h) => ({ ...h, gesture: h.gesture ? { pushed: false } : null, lastSig: null, lastTime: 0 });

/**
 * 変更を記録する。値が実際には変わっていない更新(同じ値の再設定など)は、履歴にも入れない。
 * @param {object} h 履歴
 * @param {object} prev 変更前のプロジェクト
 * @param {object} next 変更後のプロジェクト
 * @param {number} now 現在時刻(ms)
 */
export const recordChange = (h, prev, next, now, { limit = HISTORY_LIMIT, windowMs = COALESCE_MS } = {}) => {
    const sigs = diffKeys(prev, next);
    if (sigs.length === 0) return h; // 変更なし、または表示だけの変更(zoom など)

    // ジェスチャー中: 最初の変更でだけスナップショットを積み、以降は同じ操作として扱う
    if (h.gesture) {
        if (h.gesture.pushed) return h;
        return { ...h, past: pushPast(h, prev, limit), future: [], gesture: { pushed: true }, lastSig: null, lastTime: 0 };
    }

    // 直前と同じ対象(同じ要素の同じプロパティ)への更新が、時間窓内に続いている間は 1 回の操作として扱う
    const sig = sigs.join(';');
    if (h.lastSig === sig && now - h.lastTime < windowMs && h.past.length > 0) {
        return { ...h, lastTime: now };
    }
    // 新しい操作をしたら、やり直しの履歴は捨てる
    return { ...h, past: pushPast(h, prev, limit), future: [], lastSig: sig, lastTime: now };
};

/**
 * 履歴の全スナップショットを書き換える(機種名の変更や保存先の移動など、履歴に入らない変更に過去の状態を合わせる)。
 * @param {(snapshot: object) => object} fn 書き換えた新しいスナップショットを返す関数(引数は書き換えない)
 */
export const mapHistory = (h, fn) => ({ ...h, past: h.past.map(fn), future: h.future.map(fn) });

/** 元に戻す。戻せなければ null。成功時は新しい履歴と、復元するスナップショットを返す。 */
export const undo = (h, current) => {
    if (!canUndo(h)) return null;
    return {
        hist: { ...h, past: h.past.slice(0, -1), future: [...h.future, snapshotOf(current)], gesture: null, lastSig: null, lastTime: 0 },
        snapshot: h.past[h.past.length - 1]
    };
};

/** やり直す。やり直せなければ null。 */
export const redo = (h, current) => {
    if (!canRedo(h)) return null;
    return {
        hist: { ...h, past: [...h.past, snapshotOf(current)], future: h.future.slice(0, -1), gesture: null, lastSig: null, lastTime: 0 },
        snapshot: h.future[h.future.length - 1]
    };
};

/**
 * 保存時点のスナップショット(saved)と比べて、未保存の変更があるか。
 * 値で比べるため、元に戻す・手入力で同じ値に戻すなどで保存時点と同じ状態になれば「変更なし」に戻る。
 */
export const isDirty = (project, saved) => {
    if (!saved) return false;
    const cur = snapshotOf(project);
    const keys = new Set([...Object.keys(cur), ...Object.keys(saved)]);
    for (const k of keys) if (!deepEqual(cur[k], saved[k])) return true;
    return false;
};
