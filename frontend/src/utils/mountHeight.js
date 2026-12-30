export const DEFAULT_CEILING_HEIGHT = 3.0;

export const effectiveCeilingHeight = (rawHeight) => {
    const height = typeof rawHeight === 'number' || typeof rawHeight === 'string' ? Number(rawHeight) : NaN;
    return Number.isFinite(height) && height > 0 ? height : DEFAULT_CEILING_HEIGHT;
};

// 個別の取付高は保持し、計算・描画時にだけ天井高を上限とする。
export const effectiveMountHeight = (storedHeight, rawCeilingHeight) => {
    const ceiling = effectiveCeilingHeight(rawCeilingHeight);
    return storedHeight == null ? ceiling : Math.min(storedHeight, ceiling);
};
