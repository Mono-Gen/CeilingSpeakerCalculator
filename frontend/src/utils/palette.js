// ヒートマップ配色の単一の出所。キャンバスの塗りと凡例のグラデーションが同じ定義を使う。
// Google の "turbo" カラーマップの多項式近似。従来の色相回転(虹色)と同じ青→赤の直感を保ちつつ、
// 明るさが段階的に変化するため、隣り合う値の区別がつきやすく、印刷(グレースケール)にも強い。

const clamp01 = (v) => Math.max(0, Math.min(1, v));

// 最暗部(ほぼ黒の紫)はダークな背景に溶けるため、使う範囲を少し内側にとる
const T_MIN = 0.08;
const T_MAX = 0.98;

// t: 0(低い値) 〜 1(高い値) -> [r, g, b] (0-255)
export const turbo = (t) => {
    const x = clamp01(t);
    const r = 0.13572138 + x * (4.61539260 + x * (-42.66032258 + x * (132.13108234 + x * (-152.94239396 + x * 59.28637943))));
    const g = 0.09140261 + x * (2.19418839 + x * (4.84296658 + x * (-14.18503333 + x * (4.27729857 + x * 2.82956604))));
    const b = 0.10667330 + x * (12.64194608 + x * (-60.58204836 + x * (110.36276771 + x * (-89.90310912 + x * 27.34824973))));
    return [r, g, b].map(c => Math.round(clamp01(c) * 255));
};

const at = (ratio) => turbo(T_MIN + clamp01(ratio) * (T_MAX - T_MIN));

// 値(val)を min〜max の範囲で正規化し、半透明の CSS 色にする
export const heatColor = (val, min, max, alpha = 0.5) => {
    const span = max - min;
    const ratio = span > 0 ? (val - min) / span : 0;
    const [r, g, b] = at(ratio);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

// 凡例バー用。上が最大値、下が最小値(縦グラデーション)
export const legendGradient = (steps = 8) => {
    const stops = [];
    for (let i = 0; i <= steps; i++) {
        const ratio = 1 - i / steps;
        const [r, g, b] = at(ratio);
        stops.push(`rgb(${r}, ${g}, ${b}) ${Math.round((i / steps) * 100)}%`);
    }
    return `linear-gradient(to bottom, ${stops.join(', ')})`;
};
