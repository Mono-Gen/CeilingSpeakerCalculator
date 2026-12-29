// 表示言語の判定と、キーから文を作る処理。文そのものは messages.js にある。React には依存しない。
import { MESSAGES } from './messages.js';

export const LANGS = ['en', 'ja'];

/** 利用者が選んだ言語があればそれを、無ければ環境の言語から決める */
export const detectLang = (saved, envLang) =>
    LANGS.includes(saved) ? saved : (/^ja\b/i.test(envLang || '') ? 'ja' : 'en');

/** 表示中の言語で日付を書くための地域。英語は国で書き方が違うので、環境の設定にあればそれを使う */
export const dateLocale = (lang, envLangs = []) =>
    envLangs.find(l => new RegExp(`^${lang}\\b`, 'i').test(l)) || { en: 'en-US', ja: 'ja-JP' }[lang];

/** 後で(表示するときの言語で)文にするための印。params の中に、別の msg を入れてもよい */
export const msg = (key, params) => ({ key, params });

const isMsg = (v) => !!v && typeof v === 'object' && typeof v.key === 'string';

export const translate = (lang, key, params = {}) => {
    const entry = MESSAGES[key];
    if (!entry) return key;
    // 1回の置き換えで済ませ、差し込んだ値(機種名など)に含まれる {…} は置き換えない
    return entry[LANGS.indexOf(lang)].replace(/\{(\w+)\}/g, (whole, name) => {
        const value = params[name];
        if (value === undefined) return whole;
        return isMsg(value) ? translate(lang, value.key, value.params) : String(value);
    });
};

/** msg なら訳し、ただの文字列ならそのまま返す */
export const render = (lang, message) => isMsg(message) ? translate(lang, message.key, message.params) : String(message);

// Go の %q で囲まれた文字列を元に戻す。Go だけの書き方(\x00 など)で戻せないときは、そのまま使う
const unquote = (s) => { try { return JSON.parse(`"${s}"`); } catch { return s; } };

// 処理側が返す英語のエラー文と、訳のキーの対応。Go の文を変えたら、ここも変える(i18n.test.js が検査する)
const BACKEND_ERRORS = [
    [/^The blueprint image could not be copied to the project folder: (?<e>.*)$/s, 'backend.blueprintNotCopied'],
    [/^invalid speaker model name$/, 'backend.invalidModel'],
    [/^empty model name$/, 'backend.emptyModel'],
    [/^a speaker named "(?<name>.*)" already exists$/s, 'backend.nameTaken'],
    [/^cannot save speaker: filename collision could not be resolved safely$/, 'backend.nameCollision'],
    [/^cannot remove the old speaker file: (?<e>.*)$/s, 'backend.removeOld'],
    [/^cannot read speaker file (?<path>.*?): (?<e>.*)$/s, 'backend.readSpeaker'],
    [/^could not replace (?<path>.*?); the new content was kept in (?<tmp>.*?): (?<e>.*)$/s, 'backend.replaceFailed'],
    [/^the previous version was kept in (?<path>.*?): (?<e>.*)$/s, 'backend.previousKept'],
    [/^invalid path arguments$/, 'backend.invalidPath'],
    [/^empty path$/, 'backend.emptyPath'],
    [/^cannot resolve relative path without project path$/, 'backend.noProjectPath'],
    [/^cannot copy blueprint: no free filename$/, 'backend.noFreeName'],
    [/^Invalid project format: not an object$/, 'backend.notProject']
];

/** エラーを表示用にする。知っている文は msg に、知らない文(OS やブラウザのもの)はそのままの文字列にする */
export const errorDetail = (err) => {
    const text = String(err?.message || err);
    for (const [pattern, key] of BACKEND_ERRORS) {
        const m = text.match(pattern);
        if (!m) continue;
        const params = { ...m.groups };
        if (params.e !== undefined) params.e = errorDetail(params.e);
        if (params.name !== undefined) params.name = unquote(params.name);
        return msg(key, params);
    }
    return text;
};
