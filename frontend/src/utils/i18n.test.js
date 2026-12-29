// 文言の表と、画面での使い方を検査する。
// 実行: frontend ディレクトリで `node --test src/utils/i18n.test.js`
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MESSAGES } from './messages.js';
import { LANGS, detectLang, dateLocale, translate, render, msg, errorDetail } from './i18n.js';
import { loadSetting, saveSetting } from './settings.js';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(SRC, '../..');
const stripComments = (text) => text
    .replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"])\/\/.*$/gm, '$1');
const sources = fs.readdirSync(SRC, { recursive: true }).map(f => f.replaceAll('\\', '/'))
    .filter(f => /\.jsx?$/.test(f) && !f.endsWith('.test.js') && f !== 'utils/messages.js')
    .map(f => [f, stripComments(fs.readFileSync(path.join(SRC, f), 'utf8'))]);

const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

// 表の不備を文字列の一覧で返す(検査そのものも試せるように、表を引数で受け取る)
const tableProblems = (table) => Object.entries(table).flatMap(([key, entry]) => {
    if (!Array.isArray(entry) || entry.length !== LANGS.length || entry.some(t => typeof t !== 'string' || t.trim() === '')) return [`${key}: 文が揃っていない`];
    return JSON.stringify(placeholders(entry[0])) === JSON.stringify(placeholders(entry[1])) ? [] : [`${key}: 差し込む値の名前が違う`];
});

// キーらしい文字列(表にある名前空間で始まるもの)を、変数経由の利用も含めて全て集める。
// 名前空間の書き間違いも見つけられるよう、t() / say() / msg() に直接渡した文字列は、形を問わず集める
const spaces = [...new Set(Object.keys(MESSAGES).map(k => k.split('.')[0]))].join('|');
const usedKeys = (text) => [
    ...text.matchAll(new RegExp(`['"\`]((?:${spaces})\\.\\w+)['"\`]`, 'g')),
    ...text.matchAll(/(?<![\w.])(?:t|msg|say)\(\s*['"]([^'"]*)['"]/g)
].map(m => m[1]);
// キーを組み立てて渡すと、定義済みかを検査できない
const dynamicKeys = (text) => [...text.matchAll(/(?<![\w.])(?:t|msg|say)\(\s*(?:`[^`]*\$\{|'[^']*'\s*\+)/g)].map(m => m[0]);

// 文が必要とする値を渡していない呼び出し。引数の中に、値の名前があるかを見る
const missingParams = (text) => [...text.matchAll(/(?<![\w.])(?:t|msg|say)\(\s*['"]([\w.]+)['"]/g)].flatMap(m => {
    let depth = 1, end = m.index + m[0].length;
    while (depth > 0 && end < text.length) { if (text[end] === '(') depth++; if (text[end] === ')') depth--; end++; }
    const args = text.slice(m.index + m[0].length, end);
    return placeholders(MESSAGES[m[1]]?.[0] ?? '').filter(p => !new RegExp(`[{,]\\s*${p}\\s*[:,}]`).test(args)).map(p => `${m[1]} {${p}}`);
});

// 直書きの文: 大文字で始まる語を含む文字列、小文字の英単語が続く文字列、日本語を含む文字列。次の3つは除く
// - 比較の相手(e.key === 'Delete' など)と、保存するデータの初期の名前(name: 'Zone 1' など)
// - 単位・記号・機種の方式など、どちらの言語でも同じ表記
const ALLOWED = new Set(['CeilingSpeakerCalculator', 'High-Z', 'Low-Z', 'Low-Z (W)', 'SPL', 'SNR', 'SPL:', 'SNR:', 'SPL (dB)', 'SNR (dB)', 'ON', 'OFF', 'DI', 'W', 'Hz', '- Hz', '- kHz']);
const NOT_TEXT = [/^\s*import .*$/gm, /^.*console\.(?:error|warn|log)\(.*$/gm, /===\s*'[^']*'/g, /\[(?:'[A-Z]+'(?:, )?)+\]\.includes/g,
    /\b(?:name|projectName|Model):\s*'[^']*'(?:\s*\+)?/g, /'Model,Type,[^']*'/g, /(?:\|\||,) 'New Project'/g, /'v\d+\.\d+\.\d+ Desktop'/g];
const blank = (text) => NOT_TEXT.reduce((s, p) => s.replace(p, m => m.replace(/[^\n]/g, ' ')), text);
const hardcoded = (text) => blank(text).split('\n').flatMap((line, i) =>
    [...line.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)].map(m => (m[1] ?? m[2] ?? m[3]).replace(/\$\{[^}]*\}/g, '').trim())
        .filter(s => !ALLOWED.has(s) && !s.includes('var(--'))
        .filter(s => /^[^A-Za-z]*[A-Z]|(?<![\w-])[A-Z][a-z]{2,}|(?<![\w-])[a-z]{2,} [a-z]{2,}(?![\w-])|[\u3040-\u30ff\u4e00-\u9fff]/.test(s))
        .map(s => `${i + 1}: ${s}`));

test('表: 全てのキーに両方の言語の文があり、差し込む値の名前が揃っている', () => {
    assert.deepEqual(tableProblems(MESSAGES), []);
    assert.equal(tableProblems({ a: ['x'], b: ['x', ' '], c: ['{n}', '{m}'], d: ['{n}', 'n'] }).length, 4);
});

test('使うキーは全て定義済みで、使わないキーは無い', () => {
    assert.ok(sources.length > 10);
    const used = new Set(sources.flatMap(([, text]) => usedKeys(text)));
    assert.deepEqual([...used].filter(k => !Object.hasOwn(MESSAGES, k)), [], '定義されていないキー');
    assert.deepEqual(Object.keys(MESSAGES).filter(k => !used.has(k)), [], '使われていないキー');
    assert.deepEqual(sources.flatMap(([f, text]) => dynamicKeys(text).map(d => `${f} ${d}`)), [], '組み立てたキー');
    assert.deepEqual(sources.flatMap(([f, text]) => missingParams(text).map(d => `${f} ${d}`)), [], '渡していない値');
    assert.ok(usedKeys("t('app.nope')").includes('app.nope') && usedKeys("t('rom.zones')").includes('rom.zones'));
    assert.deepEqual(missingParams("t('canvas.tilt') msg('toast.renamed', { from: f(a), b: to })"), ['canvas.tilt {deg}', 'toast.renamed {to}']);
    assert.deepEqual(missingParams("msg('toast.renamed', { from: f(a), to })"), []);
    assert.equal(dynamicKeys("t('app.' + x); msg(`app.${x}`)").length, 2);
});

test('画面の部品に、文の直書きが無い', () => {
    const screens = sources.filter(([f]) => f.endsWith('.jsx') && f !== 'assets/icons.jsx');
    assert.ok(screens.some(([f]) => f === 'App.jsx') && screens.some(([f]) => f === 'components/Canvas.jsx'));
    assert.deepEqual(screens.flatMap(([f, text]) => hardcoded(text).map(h => `${f}:${h}`)), []);
    // 今ある英語の文を直書きに戻すと、見つかる(小文字1語だけの文は、部品の設定値と区別できないので見つけられない)
    const quote = (s) => JSON.stringify(s.replace(/\{(\w+)\}/g, '${$1}')).replace(/^"|"$/g, '`');
    const texts = Object.entries(MESSAGES).filter(([k]) => !k.startsWith('backend.')).map(([, [en]]) => en);
    assert.deepEqual(texts.filter(en => hardcoded(`h('b', null, ${quote(en)})`).length === 0), ['n/a', '{names}, +{n} more']);
    ['alert("Can\'t save")', "h('button', null, 'Delete')", "h('p', null, 'no speakers')", "h('p', null, '保存')"].forEach(s => assert.equal(hardcoded(s).length, 1, s));
    ["t('app.save')", "'1px solid var(--print-rule)'", "'space-between'", "'app-sidebar no-print'", "console.error('Failed to x')", "e.key === 'Delete'", "{ name: 'Measure' }", "'SPL'"]
        .forEach(s => assert.deepEqual(hardcoded(s), [], s));
});

test('Go とプロジェクトの検査が返す固定のエラー文には、全て訳がある', () => {
    const go = fs.readdirSync(ROOT).filter(f => f.endsWith('.go') && !f.endsWith('_test.go')).map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
    const js = sources.find(([f]) => f === 'utils/projectSanitizer.js')[1];
    const texts = [
        ...[...go.matchAll(/(?:errors\.New|fmt\.Errorf)\(\s*"((?:[^"\\]|\\.)*)"/g)].map(m => m[1]),
        ...[...go.matchAll(/result\.Warning = "([^"]*)" \+/g)].map(m => m[1] + '%w'),
        ...[...js.matchAll(/new Error\('([^']*)'\)/g)].map(m => m[1])
    ];
    assert.ok(texts.length >= 13, String(texts.length));
    for (const text of texts) {
        const sample = text.replace(/%q/g, '"A \\"B\\""').replace(/%s/g, 'C:\\a b\\x.json').replace(/%w/g, 'denied');
        const d = errorDetail(sample);
        assert.equal(typeof d, 'object', `訳が無い: ${text}`);
        assert.doesNotMatch(translate('ja', d.key, d.params), /\{\w+\}/);
        // 英語は、元の文と同じ内容になる(引用符の書き方だけは戻す)
        assert.equal(translate('en', d.key, d.params), sample.replaceAll('\\"', '"'));
    }
});

test('errorDetail: 入れ子のエラーも訳し、知らない文はそのまま返す', () => {
    const e = new Error('The blueprint image could not be copied to the project folder: cannot copy blueprint: no free filename');
    assert.equal(render('ja', errorDetail(e)), '図面の画像をプロジェクトのフォルダへコピーできませんでした: 使えるファイル名が無いため、図面をコピーできません');
    assert.equal(errorDetail('open C:\\x: The system cannot find the file specified.'), 'open C:\\x: The system cannot find the file specified.');
    assert.equal(errorDetail(undefined), 'undefined');
    assert.equal(render('ja', errorDetail('a speaker named "\\x00" already exists')), '「\\x00」という名前のスピーカーは既にあります');
});

test('translate: 値を差し込み、値の中の {…} や $ は書き換えない', () => {
    assert.equal(translate('en', 'toast.renamed', { from: '{to}', to: "$&'" }), 'Speaker "{to}" renamed to "$&\'".');
    assert.equal(translate('ja', 'err.saveSpeakers', { names: msg('toast.andMore', { names: '"A"', n: 2 }), e: 0 }), '"A"、ほか 2 件 を保存できませんでした: 0');
    assert.equal(render('ja', 'そのまま'), 'そのまま');
});

test('detectLang: 選んだ言語を優先し、無い・不正なら環境の言語で決める', () => {
    assert.equal(detectLang('en', 'ja-JP'), 'en');
    assert.equal(detectLang('ja', 'en-US'), 'ja');
    for (const bad of [null, '', 'fr', 'toString']) {
        assert.equal(detectLang(bad, 'ja'), 'ja');
        assert.equal(detectLang(bad, 'ja-JP'), 'ja');
        assert.equal(detectLang(bad, 'fr-FR'), 'en');
        assert.equal(detectLang(bad, undefined), 'en');
    }
    assert.equal(detectLang(null, 'jam'), 'en');
});

test('dateLocale: 環境に同じ言語の地域があれば使う', () => {
    assert.equal(dateLocale('en', ['ja', 'en-GB']), 'en-GB');
    assert.equal(dateLocale('en', ['ja']), 'en-US');
    assert.equal(dateLocale('ja', ['en-US']), 'ja-JP');
});

test('settings: 保存した値を読め、使えない環境でも例外を出さない', (t) => {
    const data = new Map();
    const ok = () => ({ getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) });
    assert.equal(loadSetting('lang', ok), null);
    saveSetting('lang', 'ja', ok);
    assert.equal(loadSetting('lang', ok), 'ja');
    const log = t.mock.method(console, 'error', () => {});
    const broken = () => { throw new Error('denied'); };
    assert.equal(loadSetting('lang', broken), null);
    saveSetting('lang', 'ja', broken);
    assert.equal(log.mock.callCount(), 2);
});
