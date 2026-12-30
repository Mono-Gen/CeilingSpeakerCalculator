import test from 'node:test';
import assert from 'node:assert/strict';
import { Acoustics } from '../acoustics.js';
import { calculateProbeDisplay, formatProbeBand, probeWithoutLevel } from './probeDisplay.js';

const probe = { x: 4, y: 1 };
const lShapedZone = {
    height: 3,
    earLevel: 1.2,
    vertices: [
        { x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 2 },
        { x: 2, y: 2 }, { x: 2, y: 6 }, { x: 0, y: 6 }
    ]
};

const fullRange = {
    Model: 'Full-range', Sensitivity: 86, ProgramPower: 1,
    FreqResponse: { min: 80, max: 16000 }, FreqRange: { min: 60, max: 20000 }
};
const subwoofer = {
    Model: 'Sub', Type: 'subwoofer', Sensitivity: 86, ProgramPower: 1,
    FreqResponse: { min: 45, max: 120 }, FreqRange: { min: 35, max: 150 }
};
const blockedSpeaker = { x: 1, y: 4, model: fullRange.Model };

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

test('L字の壁で全帯域のスピーカーが遮られると、明瞭さは対象外で特性と帯域はサブウーファーの値になる', () => {
    const display = calculateProbeDisplay({
        speakers: [blockedSpeaker, { ...probe, model: subwoofer.Model }],
        probes: [probe], zones: [lShapedZone], ambientNoise: 40, library: [fullRange, subwoofer]
    });

    assert.equal(display.fidelity, 'probe.subOnly');
    assert.equal(display.fidColor, 'var(--fidelity-none)');
    // 直下 1.8 m、1 W なので SPL は 86 - 20 log10(1.8) dB。騒音は 40 dB。
    assert.equal(display.spl, '80.9');
    assert.equal(display.snr, '40.9');
    assert.equal(display.response, '45 - 120Hz');
    assert.equal(display.range, '35 - 150Hz');
});

test('L字の壁で全機が遮られると測定点は「なし」を表示する', () => {
    const display = calculateProbeDisplay({
        speakers: [blockedSpeaker],
        probes: [probe], zones: [lShapedZone], ambientNoise: 40, library: [fullRange]
    });

    assert.deepEqual(display, {
        spl: null, snr: null, fidelity: 'probe.none', fidColor: 'var(--fidelity-none)', response: null, range: null
    });
});

test('特性と帯域には、壁の陰や出力ゼロの機種の周波数を含めない', () => {
    const audibleFullRange = {
        ...fullRange, Model: 'Audible',
        FreqResponse: { min: 100, max: 8000 }, FreqRange: { min: 90, max: 10000 }
    };
    const silentModel = {
        ...fullRange, Model: 'Silent',
        FreqResponse: { min: 20, max: 24000 }, FreqRange: { min: 15, max: 26000 }
    };
    const display = calculateProbeDisplay({
        speakers: [
            blockedSpeaker,
            { ...probe, model: audibleFullRange.Model },
            { ...probe, model: subwoofer.Model },
            { ...probe, model: silentModel.Model, lowZPower: 0 }
        ],
        probes: [probe], zones: [lShapedZone], ambientNoise: 40,
        library: [fullRange, audibleFullRange, subwoofer, silentModel]
    });

    assert.equal(display.fidelity, 'probe.full');
    assert.equal(display.response, '45 - 8.0kHz');
    assert.equal(display.range, '35 - 10.0kHz');
});

test('高域補正後に上下限が逆転した項目だけを「なし」にする', () => {
    const model = {
        ...fullRange,
        Specs: [{ isBroadband: true, sens: 0 }, { start: 4000, end: 4000, sens: -48 }]
    };
    const display = calculateProbeDisplay({
        speakers: [{ ...probe, model: model.Model }],
        probes: [probe], zones: [lShapedZone], ambientNoise: 40, library: [model]
    });

    // 48 dB の減衰では上限が 1/256 になり、特性は約 63 Hz、帯域は約 78 Hz になる。
    assert.equal(display.fidelity, 'probe.veryPoor');
    assert.equal(display.response, null);
    assert.equal(display.range, '60 - 78Hz');
    assert.equal(formatProbeBand(80, 68), null);
    assert.equal(formatProbeBand(80, 79.6), null);
    assert.equal(formatProbeBand(80, 80), '80 - 80Hz');
    assert.equal(formatProbeBand(80.2, 80.4), '80.2 - 80.2Hz');
    assert.equal(formatProbeBand(1010, 1040), '1010 - 1040Hz');
});
