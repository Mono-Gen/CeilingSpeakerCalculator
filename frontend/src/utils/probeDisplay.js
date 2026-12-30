import { Acoustics } from '../acoustics.js';

// fidelity・response・range の「なし」は probe.none を使う(probe.noLevel は英語で dB が付くため)。
export const probeWithoutLevel = (total) => {
    if (Number.isFinite(total)) return null;
    return {
        spl: null,
        snr: null,
        fidelity: 'probe.none',
        fidColor: 'var(--fidelity-none)',
        response: null,
        range: null
    };
};

export const formatProbeBand = (min, max) => {
    if (!Number.isFinite(min) || min <= 0 || !Number.isFinite(max) || max < min) return null;
    const roundedMax = Math.max(min, Math.round(max));
    const upperKHz = (roundedMax / 1000).toFixed(1);
    const upper = roundedMax >= 1000 && Number(upperKHz) >= min / 1000 ? upperKHz + 'k' : roundedMax;
    return `${min} - ${upper}Hz`;
};

export const calculateProbeDisplay = ({ speakers, probes, zones, ambientNoise, library }) => {
    const probe = probes[0];
    const zone = Acoustics.findZoneAt(probe.x, probe.y, zones) || zones[0];
    const contribution = ({ speaker, model, height }, frequency) =>
        Acoustics.getContribution(speaker, model, probe.x, probe.y, height, zone.earLevel, frequency);

    const reachingSpeakers = [];
    for (const speaker of speakers) {
        if (speaker.enabled === false || !Acoustics.isPointInPolygon(speaker.x, speaker.y, zone.vertices)) continue;
        if (!Acoustics.hasLineOfSight(speaker.x, speaker.y, probe.x, probe.y, zone.vertices)) continue;
        const model = library.find(entry => entry.Model === speaker.model);
        const height = Acoustics.getSpeakerZone(speaker, zones)?.height;
        const broadband = contribution({ speaker, model, height }, 'broadband');
        if (Number.isFinite(broadband)) reachingSpeakers.push({ speaker, model, height, broadband });
    }

    const total = Acoustics.sumSPL(reachingSpeakers.map(entry => entry.broadband));
    const unavailable = probeWithoutLevel(total);
    if (unavailable) return unavailable;

    const fullRangeSpeakers = reachingSpeakers.filter(({ model }) => model.Type !== 'subwoofer');
    const modelSpecs = [...new Set(reachingSpeakers.map(({ model }) => model))];

    // 言語の切り替えで再計算が不要になるよう、表示文言のキーを返す。
    let fidelity = 'probe.subOnly';
    let fidColor = 'var(--fidelity-none)';
    let rollOff = 0;

    if (fullRangeSpeakers.length > 0) {
        const bandTotal = frequency => Acoustics.sumSPL(fullRangeSpeakers.map(entry => contribution(entry, frequency)));
        const total1k = bandTotal('f1k');
        rollOff = Math.max(total1k - bandTotal('f2k'), total1k - bandTotal('f4k'));

        fidelity = 'probe.full'; fidColor = 'var(--fidelity-full)';
        if (rollOff > 3)  { fidelity = 'probe.good';     fidColor = 'var(--fidelity-good)'; }
        if (rollOff > 6)  { fidelity = 'probe.muffled';  fidColor = 'var(--fidelity-muffled)'; }
        if (rollOff > 10) { fidelity = 'probe.poor';     fidColor = 'var(--fidelity-poor)'; }
        if (rollOff > 15) { fidelity = 'probe.veryPoor'; fidColor = 'var(--fidelity-very-poor)'; }
    }

    const catalogResMax = Math.max(...modelSpecs.map(model => model.FreqResponse?.max || 16000));
    const catalogRanMax = Math.max(...modelSpecs.map(model => model.FreqRange?.max || 20000));
    const catalogResMin = Math.min(...modelSpecs.map(model => model.FreqResponse?.min || 80));
    const catalogRanMin = Math.min(...modelSpecs.map(model => model.FreqRange?.min || 60));
    const shiftFactor = Math.pow(2, -Math.max(0, rollOff) / 6);

    return {
        spl: total.toFixed(1),
        snr: (total - (parseFloat(ambientNoise) || 0)).toFixed(1),
        fidelity, fidColor,
        response: formatProbeBand(catalogResMin, catalogResMax * shiftFactor),
        range: formatProbeBand(catalogRanMin, catalogRanMax * shiftFactor)
    };
};
