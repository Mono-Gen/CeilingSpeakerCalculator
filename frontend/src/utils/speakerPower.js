// 入力欄で未設定と明示的な 0W を区別できるよう、既定値がなければ未設定のまま返す。
export const getLowZPower = (speaker, model) =>
    speaker.lowZPower ?? (model?.ProgramPower || model?.MaxPower || undefined);

export const getSpeakerPower = (speaker, model) => {
    // ライブラリから削除した機種は Taps の有無が分からないため、保存されている接続方式に従う。
    const isLowZ = speaker.mode === 'low-z' || (!!model && !model.Taps);
    const power = isLowZ ? (getLowZPower(speaker, model) ?? 0) : speaker.tap;
    return { isLowZ, power };
};
