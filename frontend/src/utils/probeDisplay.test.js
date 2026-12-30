import test from 'node:test';
import assert from 'node:assert/strict';
import { Acoustics } from '../acoustics.js';
import { formatProbeBand, probeWithoutLevel } from './probeDisplay.js';

test('天井が耳より低く音圧を計算できない場合は音圧・明瞭度・特性・帯域を表示しない', () => {
    const speaker = { x: 0, y: 0, z: null };
    const model = { Sensitivity: 86, ProgramPower: 1 };
    const total = Acoustics.sumSPL([Acoustics.getContribution(speaker, model, 0.5, 0, 0.3, 1.2)]);
    assert.equal(total, -Infinity);
    assert.deepEqual(probeWithoutLevel(total), {
        spl: null, snr: null, fidelity: 'probe.none', fidColor: 'var(--fidelity-none)', response: null, range: null
    });
});

test('有限でない音圧は「なし」にし、有限の音圧は表示対象とする', () => {
    for (const total of [-Infinity, Infinity, NaN]) {
        const display = probeWithoutLevel(total);
        assert.equal(display.fidelity, 'probe.none');
        assert.equal(display.response, null);
        assert.equal(display.range, null);
    }
    assert.equal(probeWithoutLevel(0), null);
    assert.equal(probeWithoutLevel(85), null);
});

test('特性・帯域は有効な周波数だけを整形する', () => {
    assert.equal(formatProbeBand(80, 16000), '80 - 16.0kHz');
    assert.equal(formatProbeBand(60, 850), '60 - 850Hz');
    for (const invalid of [0, NaN, Infinity]) {
        assert.equal(formatProbeBand(60, invalid), null);
        assert.equal(formatProbeBand(invalid, 850), null);
    }
});
