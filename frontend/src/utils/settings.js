// アプリの設定(言語など)を、このPCの localStorage に保存する。プロジェクトのデータとは別に扱う。
// 保存できない環境でも画面は動かすため、失敗は握りつぶさずログに残し、呼び出し側には既定の動きをさせる。
const PREFIX = 'ceilingSpeakerCalculator.';

/** 保存した値。無い、または読めないときは null */
export const loadSetting = (name, storage = () => globalThis.localStorage) => {
    try {
        return storage().getItem(PREFIX + name);
    } catch (err) {
        console.error('Failed to read a setting:', name, err);
        return null;
    }
};

export const saveSetting = (name, value, storage = () => globalThis.localStorage) => {
    try {
        storage().setItem(PREFIX + name, value);
    } catch (err) {
        console.error('Failed to save a setting:', name, err);
    }
};
