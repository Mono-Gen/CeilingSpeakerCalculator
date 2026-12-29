// 実行: frontend ディレクトリで `node --test src/utils/history.test.js`
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    createHistory, recordChange, undo, redo, canUndo, canRedo, snapshotOf, restoreSnapshot, isDirty,
    beginGesture, endGesture, breakCoalescing, mapHistory, diffKeys,
    IGNORED_KEYS, HISTORY_LIMIT, COALESCE_MS
} from './history.js';

// App.jsx の commit / doUndo / doRedo と同じ流れを、React 抜きで再現する小さなモデル
const makeApp = (initial) => {
    const app = { project: initial, hist: createHistory(), saved: snapshotOf(initial), now: 1000 };
    app.edit = (u, dtMs = 10_000) => { // 既定では、前の操作から十分時間が空いた別の操作とみなす
        app.now += dtMs;
        const next = { ...app.project, ...u, _ts: app.now };
        app.hist = recordChange(app.hist, app.project, next, app.now);
        app.project = next;
    };
    const apply = (r) => { if (!r) return false; app.hist = r.hist; app.project = { ...restoreSnapshot(app.project, r.snapshot), _ts: app.now }; return true; };
    app.undo = () => apply(undo(app.hist, app.project));
    app.redo = () => apply(redo(app.hist, app.project));
    app.save = () => { app.saved = snapshotOf(app.project); app.hist = breakCoalescing(app.hist); };
    app.begin = () => { app.hist = beginGesture(app.hist); };
    app.end = () => { app.hist = endGesture(app.hist); };
    return app;
};

const sp = (id, x = 0, y = 0) => ({ id, x, y, model: 'M' });
const base = () => ({
    projectName: 'P', speakers: [], zones: [{ id: 'z', name: 'Z', height: 2.7, vertices: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] }],
    probes: [{ id: 'p1', x: 5, y: 5 }, { id: 'p2', x: 7, y: 7 }], ambientNoise: 40, heatmapRange: { min: 60, max: 100 },
    zoom: 1, library: ['LIB'], _ts: 0
});

test('履歴に入れないキー: zoom / library / _ts', () => {
    assert.deepEqual([...IGNORED_KEYS].sort(), ['_ts', 'library', 'zoom']);
    const snap = snapshotOf(base());
    assert.ok(!('zoom' in snap) && !('library' in snap) && !('_ts' in snap));
    assert.equal(snap.projectName, 'P');
});

test('表示だけの変更(zoom)・ライブラリの変更は履歴に積まない', () => {
    const b = base();
    let h = createHistory();
    h = recordChange(h, b, { ...b, zoom: 2 }, 1);
    h = recordChange(h, b, { ...b, library: ['X'] }, 2);
    h = recordChange(h, b, { ...b, zoom: 3, _ts: 9 }, 3);
    assert.equal(canUndo(h), false);
});

test('同じ値の再設定は、履歴にも未保存にも影響せず、やり直しの履歴も消さない', () => {
    const app = makeApp(base());
    app.edit({ ambientNoise: 50 });
    app.undo();
    assert.equal(canRedo(app.hist), true);

    app.edit({ ambientNoise: 40 });                                   // 元の値と同じ
    assert.equal(canUndo(app.hist), false, '履歴は増えない');
    assert.equal(canRedo(app.hist), true, 'やり直しは残る');
    assert.equal(isDirty(app.project, app.saved), false);

    // updZone のように、値は同じで新しいオブジェクトを作る更新
    app.edit({ zones: app.project.zones.map(z => ({ ...z, height: 2.7 })) });
    assert.equal(canUndo(app.hist), false);
    assert.equal(isDirty(app.project, app.saved), false);
});

test('元に戻す → やり直す で、状態が正しく行き来する', () => {
    const app = makeApp(base());
    app.edit({ ambientNoise: 50 });
    app.edit({ speakers: [sp('a')] });
    app.edit({ projectName: 'Q' });

    assert.ok(app.undo());
    assert.equal(app.project.projectName, 'P');
    assert.deepEqual(app.project.speakers, [sp('a')]);
    assert.ok(app.undo());
    assert.deepEqual(app.project.speakers, []);
    assert.ok(app.undo());
    assert.equal(app.project.ambientNoise, 40);
    assert.equal(app.undo(), false, '履歴の先頭で止まる');

    assert.ok(app.redo()); assert.equal(app.project.ambientNoise, 50);
    assert.ok(app.redo()); assert.deepEqual(app.project.speakers, [sp('a')]);
    assert.ok(app.redo()); assert.equal(app.project.projectName, 'Q');
    assert.equal(app.redo(), false, '履歴の末尾で止まる');
});

test('元に戻しても zoom とライブラリは保持される', () => {
    const app = makeApp(base());
    app.edit({ speakers: [sp('a')] });
    app.edit({ zoom: 2.5 });
    app.edit({ library: ['LIB', 'NEW'] });
    app.undo();
    assert.deepEqual(app.project.speakers, []);
    assert.equal(app.project.zoom, 2.5);
    assert.deepEqual(app.project.library, ['LIB', 'NEW']);
});

test('復元: スナップショットに無かったキーは取り除かれる(古いプロジェクトに無かった項目の編集を戻せる)', () => {
    const old = base(); delete old.heatmapRange; // 旧バージョンのプロジェクトには無い
    const app = makeApp(old);
    app.edit({ heatmapRange: { min: 50, max: 90 } });
    assert.equal(isDirty(app.project, app.saved), true);
    app.undo();
    assert.ok(!('heatmapRange' in app.project), '編集で加わったキーが残らない');
    assert.equal(isDirty(app.project, app.saved), false);
});

test('元に戻した後に新しい操作をすると、やり直しの履歴は捨てられる', () => {
    const app = makeApp(base());
    app.edit({ ambientNoise: 50 });
    app.edit({ ambientNoise: 60 });
    app.undo();
    assert.equal(canRedo(app.hist), true);
    app.edit({ projectName: 'X' });
    assert.equal(canRedo(app.hist), false);
});

test('同じ対象への連続した更新は、時間窓の間 1 回の操作にまとまる(連続入力)', () => {
    const app = makeApp(base());
    app.edit({ ambientNoise: 41 }, 10_000);
    for (let i = 42; i <= 60; i++) app.edit({ ambientNoise: i }, 16);
    assert.equal(app.hist.past.length, 1);
    app.undo();
    assert.equal(app.project.ambientNoise, 40);
});

test('別の項目、または時間窓を超えた更新は、別の操作になる', () => {
    const app = makeApp(base());
    app.edit({ ambientNoise: 41 }, 10_000);
    app.edit({ projectName: 'Z' }, 10);
    assert.equal(app.hist.past.length, 2);
    app.edit({ projectName: 'Z2' }, COALESCE_MS + 1);
    assert.equal(app.hist.past.length, 3);
    app.edit({ projectName: 'Z3' }, COALESCE_MS - 1);
    assert.equal(app.hist.past.length, 3);
});

test('回帰: A を削除してすぐ(窓内に)C を追加しても、別の操作として戻せる', () => {
    const app = makeApp({ ...base(), speakers: [sp('A'), sp('B')] });
    app.edit({ speakers: [sp('B')] }, 10_000);              // A を削除
    app.edit({ speakers: [sp('B'), sp('C')] }, 50);         // 50ms 後に C を追加
    assert.equal(app.hist.past.length, 2);
    app.undo();
    assert.deepEqual(app.project.speakers.map(s => s.id), ['B'], 'C の追加だけが取り消される');
});

test('回帰: 別々のスピーカーを続けてドラッグしても、別の操作になる', () => {
    const app = makeApp({ ...base(), speakers: [sp('A'), sp('B')] });
    app.edit({ speakers: [sp('A', 1), sp('B')] }, 10_000);
    app.edit({ speakers: [sp('A', 2), sp('B')] }, 16);       // A を動かし続ける(まとまる)
    app.edit({ speakers: [sp('A', 2), sp('B', 3)] }, 100);   // 100ms 後に B を動かす(別の操作)
    assert.equal(app.hist.past.length, 2);
    app.undo();
    assert.equal(app.project.speakers.find(s => s.id === 'A').x, 2, 'B の移動だけが戻る');
    assert.equal(app.project.speakers.find(s => s.id === 'B').x, 0);
});

test('回帰: ゾーンの名前と高さ、2 つのプローブは、対象が違えば別の操作', () => {
    const app = makeApp(base());
    const z = (u) => app.project.zones.map(zz => ({ ...zz, ...u }));
    app.edit({ zones: z({ name: 'N' }) }, 10_000);
    app.edit({ zones: z({ height: 3 }) }, 20);
    assert.equal(app.hist.past.length, 2);
    const pr = (id, x) => app.project.probes.map(p => p.id === id ? { ...p, x } : p);
    app.edit({ probes: pr('p1', 6) }, 10_000);
    app.edit({ probes: pr('p2', 8) }, 20);
    assert.equal(app.hist.past.length, 4);
});

test('ジェスチャー(ドラッグ)は、途中で止まっても、全体で 1 回の操作になる', () => {
    const app = makeApp({ ...base(), speakers: [sp('A', 5)] });
    app.begin();
    app.edit({ speakers: [sp('A', 6)] }, 10_000);
    app.edit({ speakers: [sp('A', 7)] }, COALESCE_MS + 200); // 窓を超えて止まってから再開
    app.edit({ speakers: [sp('A', 8)] }, COALESCE_MS + 200);
    app.end();
    assert.equal(app.hist.past.length, 1);
    app.undo();
    assert.equal(app.project.speakers[0].x, 5, 'ドラッグ前の位置に戻る');
});

test('ジェスチャー: 変更が無い(クリックだけ)なら履歴は増えず、終了後の編集は別の操作になる', () => {
    const app = makeApp({ ...base(), speakers: [sp('A', 5)] });
    app.begin(); app.end();
    assert.equal(canUndo(app.hist), false);

    app.begin(); app.edit({ speakers: [sp('A', 6)] }); app.end();
    app.edit({ speakers: [sp('A', 7)] }, 10); // 終了直後(10ms 後)でも別の操作
    assert.equal(app.hist.past.length, 2);
});

test('保存は、連続した更新のまとめを区切る(保存時点へ確実に戻れる)', () => {
    const app = makeApp(base());
    app.edit({ projectName: 'B' }, 10_000);
    app.save();
    app.edit({ projectName: 'C' }, 100);     // 窓内でも、保存をはさんだので別の操作
    assert.equal(app.hist.past.length, 2);
    app.undo();
    assert.equal(app.project.projectName, 'B');
    assert.equal(isDirty(app.project, app.saved), false);
});

test('履歴は上限件数で古いものから捨てられる', () => {
    const app = makeApp(base());
    for (let i = 1; i <= HISTORY_LIMIT + 30; i++) app.edit({ ambientNoise: 100 + i }, 10_000);
    assert.equal(app.hist.past.length, HISTORY_LIMIT);
    let n = 0; while (app.undo()) n++;
    assert.equal(n, HISTORY_LIMIT);
});

test('未保存判定: 変更で dirty、保存で clean、元に戻して保存時点に一致すれば clean に戻る', () => {
    const app = makeApp(base());
    assert.equal(isDirty(app.project, app.saved), false);
    app.edit({ speakers: [sp('a')] });
    assert.equal(isDirty(app.project, app.saved), true);
    app.undo();
    assert.equal(isDirty(app.project, app.saved), false);
    app.redo();
    app.save();
    assert.equal(isDirty(app.project, app.saved), false);
    app.edit({ ambientNoise: 55 });
    assert.equal(isDirty(app.project, app.saved), true);
});

test('値で比べる: 範囲を変えて手入力で元の値に戻せば、未保存ではなくなる', () => {
    const app = makeApp(base());
    app.edit({ heatmapRange: { min: 70, max: 100 } });
    assert.equal(isDirty(app.project, app.saved), true);
    app.edit({ heatmapRange: { min: 60, max: 100 } }, 10_000); // 新しいオブジェクトだが、保存時点と同じ値
    assert.equal(isDirty(app.project, app.saved), false);
});

test('zoom・library の変更は未保存扱いにならない', () => {
    const app = makeApp(base());
    app.edit({ zoom: 3 });
    app.edit({ library: ['X'] });
    assert.equal(isDirty(app.project, app.saved), false);
});

test('保存後に別の編集をして元に戻すと、保存時点の状態に戻り clean になる', () => {
    const app = makeApp(base());
    app.edit({ projectName: 'saved-name' });
    app.save();
    app.edit({ projectName: 'later' });
    assert.equal(isDirty(app.project, app.saved), true);
    app.undo();
    assert.equal(app.project.projectName, 'saved-name');
    assert.equal(isDirty(app.project, app.saved), false);
});

test('履歴のスナップショットは、後の(不変な)編集で書き換わらない', () => {
    const app = makeApp(base());
    app.edit({ speakers: [sp('a')] });
    const before = app.hist.past[0];
    app.edit({ speakers: [sp('a'), sp('b')] });
    assert.deepEqual(before.speakers, []);
});

test('diffKeys: 変更のあったキーだけを、対象まで含めて返す', () => {
    const b = base();
    const next = { ...b, speakers: [sp('a')], ambientNoise: 41, zoom: 5 };
    assert.deepEqual(diffKeys(b, next), ['ambientNoise:*', 'speakers:+a']);
    assert.deepEqual(diffKeys(b, { ...b }), []);
});

test('未保存の基準が無い(null)ときは dirty にならない', () => {
    assert.equal(isDirty(base(), null), false);
});

// ---- Codex 監査(2 周目)の再現シナリオ ----
test('ゾーンの頂点を動かして元の座標へ戻すと、未保存ではなくなり、同じ座標の更新は履歴に入らない', () => {
    const app = makeApp(base());
    const move = (x) => app.project.zones.map(z => ({ ...z, vertices: z.vertices.map((v, i) => i === 0 ? { x, y: 0 } : v) }));
    app.edit({ zones: move(0) }, 10_000);                  // 同じ座標(新しい配列だが値は同じ)
    assert.equal(canUndo(app.hist), false);
    app.edit({ zones: move(0.5) }, 10_000);
    assert.equal(isDirty(app.project, app.saved), true);
    app.edit({ zones: move(0) }, 10_000);                  // 元の座標へ
    assert.equal(isDirty(app.project, app.saved), false);
});

test('範囲設定の min と max は別の対象(別々の入力欄は別の操作として戻せる)', () => {
    const app = makeApp(base());
    app.edit({ heatmapRange: { min: 70, max: 100 } }, 10_000);
    app.edit({ heatmapRange: { min: 70, max: 90 } }, 50);   // 50ms 後に max を変更
    assert.equal(app.hist.past.length, 2);
    app.undo();
    assert.deepEqual(app.project.heatmapRange, { min: 70, max: 100 });
});

test('id が重複する配列は要素を一意に対応づけられないため、保守的に「変更あり(*)」とする', () => {
    const b = { ...base(), speakers: [sp('d', 1), sp('d', 2)] };
    const next = { ...b, speakers: [sp('d', 9), sp('d', 2)] };
    assert.deepEqual(diffKeys(b, next), ['speakers:*']);
});

test('NaN 同士は同じ値とみなす(同値の再設定が履歴・未保存を作らない)', () => {
    const app = makeApp({ ...base(), speakers: [{ id: 'a', x: NaN }] });
    app.edit({ speakers: [{ id: 'a', x: NaN }] }, 10_000);
    assert.equal(canUndo(app.hist), false);
    assert.equal(isDirty(app.project, app.saved), false);
});

test('元に戻す・やり直すは、開いているジェスチャーを閉じる(後の編集が吸収されない)', () => {
    // 元に戻す: ジェスチャー内で編集(履歴に積まれる)してから、元に戻す
    const u = makeApp({ ...base(), speakers: [sp('A', 1)] });
    u.edit({ ambientNoise: 50 }, 10_000);
    u.begin();
    u.edit({ speakers: [sp('A', 2)] }, 10);
    assert.ok(u.hist.gesture);
    u.undo();
    assert.equal(u.hist.gesture, null, 'undo 後');
    const nu = u.hist.past.length;
    u.edit({ projectName: 'later' }, 10);
    assert.equal(u.hist.past.length, nu + 1, 'undo 後の編集は新しい操作');

    // やり直す: 戻した状態(やり直しあり)でジェスチャーが開き、編集せずにやり直す
    const r = makeApp({ ...base(), speakers: [sp('A', 1)] });
    r.edit({ ambientNoise: 50 }, 10_000);
    r.undo();
    r.begin();
    assert.ok(r.hist.gesture);
    assert.ok(r.redo());
    assert.equal(r.hist.gesture, null, 'redo 後');
    const nr = r.hist.past.length;
    r.edit({ projectName: 'later' }, 10);
    assert.equal(r.hist.past.length, nr + 1, 'redo 後の編集は新しい操作');
});

test('保存を始めた時点で区切る: 保存中(窓内)の編集は別の操作になり、保存時点へ戻れる', () => {
    const app = makeApp(base());
    app.edit({ projectName: 'A2' }, 10_000);
    app.edit({ projectName: 'B' }, 100);             // A→B(同じ項目なのでまとまる)
    // 非同期保存の開始: 区切り + その時点の内容を保存の基準点候補にする
    app.hist = breakCoalescing(app.hist);
    const pending = snapshotOf(app.project);
    app.edit({ projectName: 'C' }, 100);              // 保存中(窓内)の編集
    app.saved = pending;                              // 保存完了
    assert.equal(isDirty(app.project, app.saved), true, '保存中の編集は未保存のまま');
    app.undo();
    assert.equal(app.project.projectName, 'B', '保存した B に戻る');
    assert.equal(isDirty(app.project, app.saved), false);
});

test('ジェスチャー中に保存の区切りが入っても、ジェスチャーは続き、次の変更は新しい操作になる', () => {
    const app = makeApp({ ...base(), speakers: [sp('A', 1)] });
    app.begin();
    app.edit({ speakers: [sp('A', 2)] }, 10_000);
    app.hist = breakCoalescing(app.hist);             // ドラッグ中に保存した
    assert.ok(app.hist.gesture, 'ジェスチャーは続く');
    app.edit({ speakers: [sp('A', 3)] }, 10);
    app.end();
    assert.equal(app.hist.past.length, 2, '保存位置(x=2)を飛び越えない');
    app.undo();
    assert.equal(app.project.speakers[0].x, 2);
});

test('mapHistory: 元に戻す側とやり直す側の両方のスナップショットを書き換える', () => {
    const p0 = { speakers: [{ id: 1, model: 'A' }] };
    const p1 = { speakers: [{ id: 1, model: 'A' }, { id: 2, model: 'B' }] };
    const p2 = { speakers: [] };
    let h = recordChange(createHistory(), p0, p1, 0);
    h = recordChange(h, p1, p2, 10000);
    h = undo(h, p2).hist; // past: p0 / future: p2
    const renamed = mapHistory(h, s => ({ ...s, tag: 'x' }));
    assert.deepEqual(renamed.past.map(s => s.tag), ['x']);
    assert.deepEqual(renamed.future.map(s => s.tag), ['x']);
    assert.equal(h.past[0].tag, undefined);
});
