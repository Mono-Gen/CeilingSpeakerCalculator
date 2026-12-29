// 図面(canvas)で使う色。canvas は CSS の var() を解釈できないため、style.css の値を読み取って渡す。
// 色の値はここに書かず、style.css の :root だけに置く。
export const CANVAS_VARS = {
    wall: '--canvas-wall',
    wallActive: '--canvas-wall-active',
    wallPrint: '--canvas-wall-print',
    ruler: '--canvas-ruler',
    rulerActive: '--canvas-ruler-active',
    rulerPrint: '--canvas-ruler-print',
    vertex: '--canvas-vertex',
    vertexSelected: '--canvas-vertex-selected',
    vertexOutline: '--canvas-vertex-outline',
    coverage: '--canvas-coverage',
    coverageShadow: '--canvas-coverage-shadow',
    beamEdge: '--canvas-beam-edge',
    target: '--canvas-target',
    outline: '--canvas-outline',
    speaker: '--canvas-speaker',
    speakerSelected: '--canvas-speaker-selected',
    disabled: '--canvas-disabled',
    disabledCross: '--canvas-disabled-cross',
    label: '--canvas-label',
    labelDisabled: '--canvas-label-disabled',
    labelPrint: '--canvas-label-print',
    labelHaloPrint: '--canvas-label-halo-print',
    tilt: '--canvas-tilt',
    probe: '--canvas-probe',
    calibrate: '--canvas-calibrate'
};

/**
 * 図面の色をまとめて読み取る。描画のたびには呼ばない(スタイルの計算が走るため)。
 * @param {(name: string) => string} getValue CSS 変数の名前から値を返す関数
 */
export const readCanvasColors = (getValue) =>
    Object.fromEntries(Object.entries(CANVAS_VARS).map(([key, name]) => [key, getValue(name).trim()]));
