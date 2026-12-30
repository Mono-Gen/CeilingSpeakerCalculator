import test from 'node:test';
import assert from 'node:assert/strict';
import { getLowZPower, getSpeakerPower } from './speakerPower.js';

const model = { Taps: '15,5', ProgramPower: 30, MaxPower: 60 };
const lowZ = { mode: 'low-z', tap: 15 };

for (const [name, speaker, spec, expected] of [
    ['入力値を優先', { ...lowZ, lowZPower: 12 }, model, 12],
    ['入力した 0W を保持', { ...lowZ, lowZPower: 0 }, model, 0],
    ['未設定なら ProgramPower', { ...lowZ, lowZPower: null }, model, 30],
    ['ProgramPower がなければ MaxPower', lowZ, { Taps: '15', MaxPower: 60 }, 60],
    ['Taps がなければ Low-Z', { mode: 'high-z', tap: 15 }, { ProgramPower: 30 }, 30],
]) {
    test(`Low-Z: ${name}`, () => {
        assert.equal(getLowZPower(speaker, spec), expected);
        assert.deepEqual(getSpeakerPower(speaker, spec), { isLowZ: true, power: expected });
    });
}

test('Low-Z の既定値なしは入力欄で空欄、計算・表示で 0W', () => {
    const spec = { Taps: '15', ProgramPower: 0, MaxPower: 0 };
    assert.equal(getLowZPower(lowZ, spec), undefined);
    assert.deepEqual(getSpeakerPower(lowZ, spec), { isLowZ: true, power: 0 });
});

test('High-Z は Low-Z の入力値を保持していてもタップを使う', () => {
    const speaker = { mode: 'high-z', tap: 5, lowZPower: 12 };
    assert.deepEqual(getSpeakerPower(speaker, model), { isLowZ: false, power: 5 });
});

test('機種が見つからない High-Z は、タップ値のまま扱う', () => {
    assert.deepEqual(getSpeakerPower({ mode: 'high-z', tap: 15, lowZPower: null }), { isLowZ: false, power: 15 });
});

test('レポートで機種が見つからない場合も Low-Z の入力値と 0W の既定値を扱える', () => {
    assert.deepEqual(getSpeakerPower({ ...lowZ, lowZPower: 12 }), { isLowZ: true, power: 12 });
    assert.deepEqual(getSpeakerPower(lowZ), { isLowZ: true, power: 0 });
});
