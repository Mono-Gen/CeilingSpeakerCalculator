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
    if (!Number.isFinite(min) || min <= 0 || !Number.isFinite(max) || max <= 0) return null;
    const upper = max >= 1000 ? (max / 1000).toFixed(1) + 'k' : max;
    return `${min} - ${upper}Hz`;
};
