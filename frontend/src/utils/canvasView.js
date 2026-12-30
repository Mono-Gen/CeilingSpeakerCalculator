// 表示領域の大きさが変わったとき、中央に見えている場所を中央に保つ表示位置を返す(倍率は変えない)。
export const keepCenter = (view, prev, next) => ({
    x: view.x + (next.width - prev.width) / 2,
    y: view.y + (next.height - prev.height) / 2
});
