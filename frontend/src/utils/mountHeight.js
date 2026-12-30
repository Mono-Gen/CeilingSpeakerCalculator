export const DEFAULT_CEILING_HEIGHT = 3.0;
const DEFAULT_EAR_HEIGHT = 1.2;

const numericHeight = (value) =>
    typeof value === 'number' || (typeof value === 'string' && value.trim() !== '') ? Number(value) : NaN;

export const effectiveCeilingHeight = (rawHeight) => {
    const height = numericHeight(rawHeight);
    return Number.isFinite(height) && height > 0 ? height : DEFAULT_CEILING_HEIGHT;
};

export const effectiveEarHeight = (rawHeight) => {
    const height = numericHeight(rawHeight);
    return Number.isFinite(height) && height >= 0 ? height : DEFAULT_EAR_HEIGHT;
};

// 個別の取付高は保持し、計算・描画時にだけ天井高を上限とする。
export const effectiveMountHeight = (storedHeight, rawCeilingHeight) => {
    const ceiling = effectiveCeilingHeight(rawCeilingHeight);
    return storedHeight == null ? ceiling : Math.min(storedHeight, ceiling);
};
