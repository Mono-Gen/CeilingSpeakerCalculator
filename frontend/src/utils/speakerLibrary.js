// スピーカーライブラリ(機種の一覧)を扱う純粋関数。React にも保存処理にも依存しない。
// 一覧は Model(機種名)で一意に扱い、渡された配列は書き換えない。

/** 同じ機種名があれば置き換え、無ければ末尾に足す。 */
export const upsertSpeakers = (library, items) => {
    const next = [...library];
    for (const item of items) {
        const idx = next.findIndex(m => m.Model === item.Model);
        if (idx >= 0) next[idx] = item; else next.push(item);
    }
    return next;
};

/** 機種 oldModel を spk で置き換える(名前変更)。並び順は保つ。 */
export const renameInLibrary = (library, oldModel, spk) => {
    const rest = library.filter(m => m.Model !== spk.Model || m.Model === oldModel);
    return rest.some(m => m.Model === oldModel)
        ? rest.map(m => m.Model === oldModel ? spk : m)
        : [...rest, spk];
};

export const removeFromLibrary = (library, model) => library.filter(m => m.Model !== model);

/** 配置済みスピーカーの機種名を付け替える。該当が無ければ同じ配列を返す。 */
export const renamePlacedModel = (speakers, oldModel, newModel) =>
    speakers.some(s => s.model === oldModel)
        ? speakers.map(s => s.model === oldModel ? { ...s, model: newModel } : s)
        : speakers;

/**
 * 複数の機種を 1 つずつ保存し、保存できたものと失敗したものを分けて返す。
 * 1 件の失敗で残りを止めない。画面の一覧には saved だけを反映すること。
 * @param {object[]} items 機種(同じ名前が複数あれば後のものを使う)
 * @param {(spk: object) => Promise<object|void>} save 1 件を保存する関数。実際に保存されている仕様を返したら、それを saved に入れる
 */
export const saveSpeakers = async (items, save) => {
    const saved = [], failed = [];
    for (const spk of upsertSpeakers([], items)) {
        try {
            saved.push((await save(spk)) || spk);
        } catch (error) {
            failed.push({ spk, error });
        }
    }
    return { saved, failed };
};

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v) => (v === null || v === undefined ? '' : String(v));

// 比べるための正規形。Go で保存すると、無い項目は 0 や空になるため、その違いは「同じ」とみなす
const canonical = (m) => JSON.stringify([
    str(m.Type), str(m.FormFactor), num(m.Sensitivity), str(m.Taps), num(m.MaxPower), num(m.ProgramPower),
    num(m.FreqResponse?.min), num(m.FreqResponse?.max), num(m.FreqRange?.min), num(m.FreqRange?.max),
    Object.keys(m.Profiles || {}).sort().map(k => [k, num(m.Profiles[k])]),
    num(m.H_Beam), num(m.V_Beam),
    (m.Specs || []).map(s => [num(s.start), num(s.end), num(s.di), num(s.sens), !!s.isBroadband])
]);

/** 計算に使う仕様が同じか。製品ページの URL の違いは、計算に影響しないので無視する。 */
export const sameSpec = (a, b) => canonical(a) === canonical(b);

/**
 * プロジェクトを開いたときに使う機種の一覧を決める。
 * プロジェクトで使われている機種は、プロジェクトに入っている仕様を優先する(保存した時と同じ計算結果にするため)。
 * 手元のライブラリ(localLib)は変えない。
 * @param {object[]} localLib 手元のライブラリ
 * @param {object[]} projectSpecs プロジェクトに入っている仕様
 * @param {string[]} usedModels プロジェクトに配置されている機種名
 * @returns {{library: object[], added: object[], conflicts: string[]}}
 *   added: 手元に無い機種 / conflicts: 手元と仕様が違うため、プロジェクト側を使う機種の名前
 */
export const resolveProjectLibrary = (localLib, projectSpecs, usedModels) => {
    const used = new Set(usedModels);
    const seen = new Set();
    const overrides = [], added = [], conflicts = [];
    for (const spec of projectSpecs) {
        if (seen.has(spec.Model)) continue;
        seen.add(spec.Model);
        const local = localLib.find(m => m.Model === spec.Model);
        if (!local) added.push(spec);
        else if (used.has(spec.Model) && !sameSpec(local, spec)) {
            overrides.push(spec);
            conflicts.push(spec.Model);
        }
    }
    return { library: upsertSpeakers(localLib, [...overrides, ...added]), added, conflicts };
};
