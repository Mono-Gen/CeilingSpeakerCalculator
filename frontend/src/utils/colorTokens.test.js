// 色の値が style.css の :root(とヒートマップの palette.js)だけに書かれていることを検査する。
// 実行: frontend ディレクトリで `node --test src/utils/colorTokens.test.js`
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CANVAS_VARS, readCanvasColors } from './canvasColors.js';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(SRC, file), 'utf8');
const sources = fs.readdirSync(SRC, { recursive: true }).map(f => f.replaceAll('\\', '/'))
    .filter(f => /\.(css|jsx?)$/.test(f) && !f.endsWith('.test.js') && f !== 'utils/palette.js');

// 行番号を保ったまま、コメントを空白にする(URL の // は残す)
const stripComments = (text) => text
    .replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"])\/\/.*$/gm, '$1');

// CSS の色の名前(CSS Color 4 の一覧)
const NAMED = `
    aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood
    cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray
    darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen
    darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue
    firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew
    hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan
    lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray
    lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid
    mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream
    mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen
    paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown
    royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow
    springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen
`.trim().split(/\s+/).join('|');
const NOTATION = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/gi;
// CSS は宣言の値(カンマや改行を含む)から、色の名前を単語として探す。変数名(--x-white)の一部は数えない
const cssColors = (text) => [...text.matchAll(/[\w-]+\s*:([^;{}]*)/g)].flatMap(d =>
    [...d[1].matchAll(new RegExp(`(?<![\\w-])(?:${NAMED})(?![\\w-])`, 'gi'))].map(m => ({ index: d.index + d[0].length - d[1].length + m.index, text: m[0] })));
// JS は、色の名前だけの文字列('red')と、色に関わる属性の文字列の中の名前('1px solid black')を探す
const jsColors = (text) => [
    new RegExp(`(['"\`])(?:${NAMED})\\1`, 'gi'),
    new RegExp(`(?:color|background|border|outline|shadow|fill|stroke|filter)[\\w-]*['"]?\\s*[:=]\\s*['"\`][^'"\`\\n]*(?<![\\w-])(?:${NAMED})(?![\\w-])`, 'gi')
].flatMap(p => [...text.matchAll(p)].map(m => ({ index: m.index, text: m[0] })));
const colorLiterals = (text, isCss) => [
    ...[...text.matchAll(NOTATION)].map(m => ({ index: m.index, text: m[0] })),
    ...(isCss ? cssColors(text) : jsColors(text))
];

const css = stripComments(read('style.css'));
const rootBlock = css.match(/:root\s*\{([\s\S]*?)\}/);
const definitions = [...rootBlock[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]);
const defined = new Map(definitions);

test('検査そのもの: 直書きの色を見つけ、色でないものは数えない', () => {
    const cssBad = ['a { color: #38bdf8; }', 'a { color: white; }', 'a { background: hsl(1 2% 3%) }', 'a { background: linear-gradient(to right, var(--a), black); }',
        'a { box-shadow: 0 0 1px var(--a),\n 0 0 2px black; }', 'a { color: var(--x, white); }', 'a { filter: drop-shadow(0 0 2px darkred); }', 'a { color: color(display-p3 1 0 0); }'];
    const jsBad = ["color: '#fff'", "ctx.fillStyle = 'rgba(0,0,0,0.5)'", "ctx.strokeStyle = 'red'", "border: '1px solid black'", "g.addColorStop(0, 'red')",
        "const c = sel ? 'white' : other", "ctx.fillStyle = sel\n ? 'rebeccapurple'\n : x", 'fill: "lightgray"'];
    const cssGood = ['a { color: var(--text-on-accent); }', 'a { white-space: nowrap; }', 'a { color: inherit; background: none; }', 'a { color: var(--x-white); }'];
    const jsGood = ["background: 'none'", "'#root'", "border: '1px solid var(--print-rule)'", 'const x = 1;// #fff', "'https://example.com/'", "'a black box'", "Icon('plus')"];
    cssBad.forEach(t => assert.ok(colorLiterals(stripComments(t), true).length > 0, t));
    jsBad.forEach(t => assert.ok(colorLiterals(stripComments(t), false).length > 0, t));
    cssGood.forEach(t => assert.deepEqual(colorLiterals(stripComments(t), true), [], t));
    jsGood.forEach(t => assert.deepEqual(colorLiterals(stripComments(t), false), [], t));
});

test('色の直書きが :root と palette.js 以外に無い', () => {
    assert.ok(sources.includes('App.jsx') && sources.includes('components/Canvas.jsx') && sources.includes('style.css'));
    const found = [];
    for (const file of sources) {
        let text = stripComments(read(file));
        if (file === 'style.css') text = text.replace(rootBlock[0], m => m.replace(/[^\n]/g, ' '));
        for (const c of colorLiterals(text, file.endsWith('.css'))) found.push(`${file}:${text.slice(0, c.index).split('\n').length} ${c.text}`);
    }
    assert.deepEqual(found, []);
});

test('変数は重複なく定義され、使う変数は全て定義済みで、使わない変数は無い', () => {
    assert.equal(defined.size, definitions.length, '同じ名前の変数が2回定義されている');
    const used = new Set();
    // var() での利用と、canvasColors.js のように名前だけを文字列で渡す利用を集める
    for (const file of sources) for (const m of stripComments(read(file)).matchAll(/var\(\s*(--[\w-]+)|['"](--[\w-]+)['"]/g)) used.add(m[1] || m[2]);
    assert.deepEqual([...used].filter(n => !defined.has(n)), [], '定義されていない変数');
    assert.deepEqual([...defined.keys()].filter(n => !used.has(n)), [], '使われていない変数');
});

test('Canvas.jsx が使う色は、全て canvasColors.js にある', () => {
    const used = new Set([...stripComments(read('components/Canvas.jsx')).matchAll(/\bcolors\.(\w+)/g)].map(m => m[1]));
    assert.deepEqual([...used].sort(), Object.keys(CANVAS_VARS).sort());
});

test('readCanvasColors: 全ての色を、前後の空白を除いて返す', () => {
    const colors = readCanvasColors(name => ` ${defined.get(name) ?? ''} `);
    for (const [key, name] of Object.entries(CANVAS_VARS)) {
        assert.ok(colors[key], `${key} の値が空`);
        assert.equal(colors[key], defined.get(name));
    }
});
