// 図面の参照(blueprintUrl)のパスを扱う純粋関数。

/** 絶対パス、または data: などの URL か。Go 側の isAbsoluteRef と揃える。 */
export const isAbsoluteRef = (url) => url.includes(':') || url.startsWith('/') || url.startsWith('\\');

const dirOf = (p) => p.slice(0, Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1);

/**
 * プロジェクトの保存先が変わったとき、元に戻す履歴の中などに残る図面の参照を、新しい保存先でも開ける形にする。
 *  - 保存した図面と同じ参照は、保存後の参照に置き換える
 *  - それ以外の相対パスは、元のプロジェクトの場所を基準にした絶対パスにする
 * @param {string|null} url 直す参照(oldPath を基準にしたもの)
 * @param {object} save
 * @param {string} save.oldPath url の基準になっているプロジェクトファイルの場所(未保存なら空)
 * @param {string} save.sourcePath 保存を始めた時のプロジェクトファイルの場所(before の基準)
 * @param {string} save.newPath 保存したプロジェクトファイルの場所(after の基準)
 * @param {string|null} save.before 保存した図面の、保存前の参照
 * @param {string|null} save.after 保存した図面の、保存後の参照
 */
export const rebaseBlueprint = (url, { oldPath, sourcePath, newPath, before, after }) => {
    if (!url) return url;
    const absolute = isAbsoluteRef(url);
    // 相対パスは、基準の場所も同じでなければ、文字列が同じでも別の画像を指す
    if (after && url === before && (absolute || oldPath === sourcePath)) return after;
    const oldDir = dirOf(oldPath);
    if (absolute || !oldDir || oldDir === dirOf(newPath)) return url;
    return oldDir + url;
};

/**
 * 続けて予約した保存のうち、まだ終わっていないもの(op)に、先に終わった保存(done)の結果を引き継ぐ。
 * 同じ図面を保存していたなら、現在の状態の参照は done の保存後の形に変わっているので、op が探す参照もそれに合わせる。
 * @param {{base: string, ref: string|null}} op base を基準にした、保存中の図面の参照
 * @param {{base: string, ref: string|null, newPath: string, after: string|null}} done 終わった保存
 */
export const followSave = (op, { base, ref, newPath, after }) =>
    ref && after && op.ref === ref && (isAbsoluteRef(ref) || op.base === base) ? { ...op, base: newPath, ref: after } : op;
