// 実行: frontend ディレクトリで `node --test src/utils/palette.test.js`
import test from 'node:test';
import assert from 'node:assert/strict';
import { heatColor, legendGradient } from './palette.js';

test('範囲外の値は両端の色にクランプされる', () => {
    assert.equal(heatColor(-100, 60, 100), heatColor(60, 60, 100));
    assert.equal(heatColor(999, 60, 100), heatColor(100, 60, 100));
});

test('min と max が等しくても NaN にならない', () => {
    assert.ok(!heatColor(70, 70, 70).includes('NaN'));
});

test('低い値と高い値は別の色になる', () => {
    assert.notEqual(heatColor(60, 60, 100), heatColor(100, 60, 100));
});

test('凡例グラデーションの先頭(上端)は最大値の色、末尾(下端)は最小値の色', () => {
    const rgb = (c) => c.match(/\d+/g).slice(0, 3).join(', ');
    const g = legendGradient(4);
    assert.ok(g.startsWith(`linear-gradient(to bottom, rgb(${rgb(heatColor(100, 60, 100))})`));
    assert.ok(g.includes(`rgb(${rgb(heatColor(60, 60, 100))}) 100%`));
});
