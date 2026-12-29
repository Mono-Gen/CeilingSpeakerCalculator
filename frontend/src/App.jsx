import React, { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react';
import { Acoustics } from './acoustics.js';
import { Icon } from './assets/icons.jsx';
import RoomPanel from './components/RoomPanel.jsx';
import LibraryPanel from './components/LibraryPanel.jsx';
import Canvas from './components/Canvas.jsx';
import * as Backend from '../wailsjs/go/main/App.js';
import { parseSpeakersCSV } from './utils/csvParser.js';
import { saveSpeakers, upsertSpeakers, renameInLibrary, removeFromLibrary, renamePlacedModel, resolveProjectLibrary } from './utils/speakerLibrary.js';
import { fitHeatmapStep, DRAW_BUDGET, PRINT_BUDGET } from './utils/heatmapGrid.js';
import { isAbsoluteRef, rebaseBlueprint, followSave } from './utils/blueprintPath.js';
import { validateAndSanitizeProject } from './utils/projectSanitizer.js';
import { legendGradient } from './utils/palette.js';
import { generateLayout, evaluateLayout, computeAutoRadius, mergeAutoLayout } from './utils/autoLayout.js';
import { detectLang, dateLocale, translate, render, msg, errorDetail } from './utils/i18n.js';
import { loadSetting, saveSetting } from './utils/settings.js';
import { createHistory, recordChange, undo as undoHistory, redo as redoHistory, canUndo, canRedo, snapshotOf, restoreSnapshot, isDirty, beginGesture, endGesture, breakCoalescing, mapHistory } from './utils/history.js';

const h = React.createElement;

// Safe UUID Generator with fallback for non-secure context
const generateUUID = () => {
    if (typeof window !== 'undefined' && window.crypto && window.crypto.randomUUID) {
        return window.crypto.randomUUID();
    }
    return Math.random().toString(36).substring(2, 15) + '-' + Date.now().toString(36);
};

export const App = () => {
    // 表示言語。プロジェクトのデータではないので、未保存の判定にも、元に戻す履歴にも関わらない
    const [lang, setLang] = useState(() => detectLang(loadSetting('lang'), navigator.language));
    const t = useCallback((key, params) => translate(lang, key, params), [lang]);
    // 確認の小窓など、非同期の処理の後で出す文のため、最新の言語を参照する
    const langRef = useRef(lang);
    const langSeqRef = useRef(Date.now());
    const say = useCallback((key, params) => translate(langRef.current, key, params), []);
    const switchLang = () => {
        const next = lang === 'ja' ? 'en' : 'ja';
        saveSetting('lang', next);
        setLang(next);
    };
    useLayoutEffect(() => {
        langRef.current = lang;
        document.documentElement.lang = lang; // 漢字の字形と、読み上げの言語を合わせる
        // 保存や終了確認のダイアログは Go 側が出すので、言語を伝える(番号は、届く順の入れ替わりを防ぐため)
        Backend.SetLanguage(++langSeqRef.current, lang).catch(err => console.error("Failed to report the language:", err));
    }, [lang]);

    // Current opened project file path on desktop
    const [currentPath, setCurrentPathState] = useState('');
    // 保存の完了時など、画面の更新を待たずに最新の場所を知る必要がある処理のため、Ref も同時に更新する
    const currentPathRef = useRef('');
    const setCurrentPath = useCallback((path) => { currentPathRef.current = path; setCurrentPathState(path); }, []);
    const [recentFiles, setRecentFiles] = useState([]);
    
    // Display URL for canvas (always base64/dataurl resolved)
    const [blueprintDisplayUrl, setBlueprintDisplayUrl] = useState(null);

    // Toast Notification System state
    const [toasts, setToasts] = useState([]);

    // message は msg() で作る。文にするのは表示するときなので、表示中に言語を切り替えると訳も変わる
    const showToast = useCallback((message, type = 'info', duration = 3000) => {
        const id = generateUUID();
        setToasts(t => [...t, { id, message, type }]);
        setTimeout(() => {
            setToasts(t => t.filter(x => x.id !== id));
        }, duration);
    }, []);

    const initialZoneId = useMemo(() => 'z-' + generateUUID(), []);

    const [project, setProject] = useState({
        projectName: 'New Project',
        blueprintUrl: null, pixelsPerMeter: 50, ambientNoise: 40, gridSize: 0.2, zoom: 0.8, frequency: 'broadband',
        showHeatmap: true,
        heatmapRange: { min: 60, max: 100 },
        snrRange: { min: 5, max: 40 },
        zones: [{ id: initialZoneId, name: 'Zone 1', x: 0, y: 0, width: 10, depth: 10, height: 2.7, earLevel: 1.2, vertices: [{x:0, y:0}, {x:10, y:0}, {x:10, y:10}, {x:0, y:10}] }],
        speakers: [], probes: [{ id: 'p1', name: 'Measure', x: 5, y: 5 }],
        library: []
    });

    const [tab, setTab] = useState('room');
    const [interactionMode, setInteractionMode] = useState('select');
    const [disp, setDisp] = useState('spl');
    const [selSpk, setSelSpk] = useState(null);
    const [actZone, setActZone] = useState(initialZoneId);
    const [selModel, setSelModel] = useState('');
    const [selVertex, setSelVertex] = useState(null);
    const [centerToken, setCenterToken] = useState(0);
    // 元に戻す/やり直すのたびに増える番号。画面の更新を待たず、Canvas が古いドラッグを見分けるために Ref で持つ
    const dragEpochRef = useRef(0);
    const [showProbePopup, setShowProbePopup] = useState(false);

    // Initial Load
    useEffect(() => {
        // Load library from Go
        runLibraryOp(async () => applyLocalLibrary((await Backend.GetLibrary()) || [])).catch(err => {
            console.error("Failed to load speaker library:", err);
            showToast(msg('err.loadLibrary', { e: errorDetail(err) }), "error");
        });

        // Load recent files history
        Backend.GetRecentFiles().then(files => {
            setRecentFiles(files || []);
        }).catch(err => {
            console.error("Failed to load recent files:", err);
            showToast(msg('err.loadRecent', { e: errorDetail(err) }), "error");
        });
    }, []);

    // Load Image to base64 if it's a relative path path
    useEffect(() => {
        const url = project.blueprintUrl;
        if (!url) {
            setBlueprintDisplayUrl(null);
            return;
        }

        // If it is already base64 data url, set directly
        if (url.startsWith('data:')) {
            setBlueprintDisplayUrl(url);
            return;
        }

        // 依存が変わった(別プロジェクト/別図面になった)後に届いた古い応答を破棄するための印
        let cancelled = false;
        const isAbs = isAbsoluteRef(url);

        if (isAbs || currentPath) {
            // Absolute path は直接、Relative path は currentPath 基準で読む
            Backend.LoadBlueprint(isAbs ? "" : currentPath, url).then(base64Data => {
                if (!cancelled) setBlueprintDisplayUrl(base64Data);
            }).catch(err => {
                if (cancelled) return;
                console.error("Failed to load blueprint file:", err);
                showToast(msg('err.loadBlueprint', { e: errorDetail(err) }), "error");
                // 読み込みエラー時は以前表示されていた表示URLを維持する（即時nullにして画面を真っ白にしない）
            });
        } else {
            // 相対パスだが基準となるプロジェクトパスが無い(D&D読込など)。
            // 前のプロジェクトの図面が残らないよう消し、理由を通知する。
            setBlueprintDisplayUrl(null);
            showToast(msg('err.blueprintUnresolved'), "error");
        }
        return () => { cancelled = true; };
    }, [project.blueprintUrl, currentPath]);

    const refreshRecentFiles = () => {
        Backend.GetRecentFiles().then(files => {
            setRecentFiles(files || []);
        }).catch(err => {
            console.error("Failed to refresh recent files:", err);
            showToast(msg('err.updateRecent', { e: errorDetail(err) }), "error");
        });
    };

    // 最新のプロジェクト。state の更新は非同期なので、連続した更新や、古いクロージャ(キー入力など)から
    // 呼ばれても最新を参照できるよう、プロジェクトを変更する全ての経路でこの Ref も同時に更新する。
    const projectRef = useRef(project);
    // 手元のライブラリ(ファイルにある仕様)。project.library は、開いているプロジェクトの仕様を重ねたもの。
    // 分けて持つことで、あるプロジェクトの仕様が、次に開くプロジェクトへ持ち越されない。
    const localLibRef = useRef([]);
    // ライブラリのファイル操作の直列化用
    const libraryChainRef = useRef(Promise.resolve());
    // 読込・新規でプロジェクトが切り替わるたびに増やす。完了待ちの保存が古い結果を反映しないための印
    const sessionRef = useRef(0);
    // 保存の通し番号と、最後に結果を反映した保存の番号。続けて「名前を付けて保存」したとき、
    // 古い保存の完了が、新しい保存先の状態を上書きしないための印(同一プロジェクト内の保存同士の順序づけ)
    const saveSeqRef = useRef(0);
    const appliedSaveRef = useRef(0);
    // 保存要求の直列化用(前の保存が終わってから次を始める)
    const saveChainRef = useRef(Promise.resolve());
    // まだ終わっていない保存が持つ、図面の参照(followSave で更新する)
    const pendingSavesRef = useRef(new Set());
    // 元に戻す/やり直しの履歴(Ref に持ち、ボタンの有効/無効や未保存表示の再描画だけ state で行う)
    const histRef = useRef(createHistory());
    // 保存(または読込)した時点のスナップショット。未保存の変更があるかの判定に使う
    const savedRef = useRef(snapshotOf(project));
    const [, setHistVersion] = useState(0);
    const bumpHist = useCallback(() => setHistVersion(v => v + 1), []);

    // 履歴にも未保存判定にも関係しない置き換え(ライブラリの再読込など)
    const replaceProject = useCallback((next) => { projectRef.current = next; setProject(next); }, []);

    // 編集の入口。変更前後を履歴に記録してから反映する。
    // ドラッグ中の移動や数値入力の連続変更は、同じ項目への更新が続く間 1 回の操作としてまとまる。
    const commit = useCallback((computeNext) => {
        const prev = projectRef.current;
        const next = computeNext(prev);
        // 値が実際に変わっていない更新(同じ値の再設定など)は、履歴に入らない
        histRef.current = recordChange(histRef.current, prev, next, Date.now());
        replaceProject(next);
        bumpHist();
    }, [bumpHist, replaceProject]);
    const updProj = useCallback((u) => commit(p => ({ ...p, ...u, _ts: Date.now() })), [commit]);
    const updZone = useCallback((id, u) => commit(p => ({ ...p, zones: p.zones.map(z => z.id === id ? { ...z, ...u } : z), _ts: Date.now() })), [commit]);

    // 読込・新規などで別のプロジェクトに切り替えたとき: 履歴を捨て、未保存の基準点を取り直す
    const switchProject = useCallback((next) => {
        replaceProject(next);
        dragEpochRef.current++; // 進行中のドラッグが、新しいプロジェクトの要素を動かさないようにする
        // 旧プロジェクトのスピーカー・頂点の選択が、新しいプロジェクトの別の要素を指さないようにする
        setSelSpk(null);
        setSelVertex(null);
        histRef.current = createHistory();
        savedRef.current = snapshotOf(next);
        bumpHist();
    }, [bumpHist, replaceProject]);

    const dirty = isDirty(project, savedRef.current);
    // ウィンドウを閉じるときの確認は Go 側で行うため、未保存かどうかを伝えておく
    // 重い描画(Canvas の useEffect)より先に伝わるよう useLayoutEffect を使い、番号を付けて順序の入れ替わりを防ぐ
    const unsavedSeqRef = useRef(Date.now());
    useLayoutEffect(() => {
        Backend.SetUnsaved(++unsavedSeqRef.current, dirty).catch(err => console.error("Failed to report the unsaved state:", err));
    }, [dirty]);
    // 未保存の変更があるときだけ確認する(捨ててよければ true)
    const confirmDiscard = () => !isDirty(projectRef.current, savedRef.current) || window.confirm(say('ask.discard'));

    // 履歴のスナップショットを現在のプロジェクトへ重ねる(zoom・library は保持される)
    const applySnapshot = useCallback((r) => {
        histRef.current = r.hist;
        // 進行中のドラッグを中止する(続けると、復元で消えた頂点の番号のまま別の頂点を動かしてしまう)
        dragEpochRef.current++;
        // zoom・library は現在の値を保ち、スナップショットに無かったキーは取り除く
        const next = { ...restoreSnapshot(projectRef.current, r.snapshot), _ts: Date.now() };
        replaceProject(next);
        // 復元後に存在しないスピーカー・頂点・ゾーンを選択したままにしない
        setSelSpk(null);
        setSelVertex(null);
        setActZone(cur => next.zones.some(z => z.id === cur) ? cur : next.zones[0].id);
        bumpHist();
    }, [bumpHist, replaceProject]);
    const doUndo = useCallback(() => { const r = undoHistory(histRef.current, projectRef.current); if (r) applySnapshot(r); }, [applySnapshot]);
    const doRedo = useCallback(() => { const r = redoHistory(histRef.current, projectRef.current); if (r) applySnapshot(r); }, [applySnapshot]);

    // ドラッグなど「マウスを押してから離すまで」を、履歴上の 1 回の操作にする(Canvas から呼ばれる)。
    // マウスをキャンバスの外で離しても終了するよう、window でも終了を拾う。
    const beginEdit = useCallback(() => { histRef.current = beginGesture(histRef.current); }, []);
    const endEdit = useCallback(() => { histRef.current = endGesture(histRef.current); }, []);
    useEffect(() => {
        window.addEventListener('mouseup', endEdit);
        window.addEventListener('blur', endEdit);
        return () => {
            window.removeEventListener('mouseup', endEdit);
            window.removeEventListener('blur', endEdit);
        };
    }, [endEdit]);
    
    // (projectRef / sessionRef / 履歴は、上の編集の入口の定義にまとめた)

    // Keybinds (Delete, Save)
    useEffect(() => {
        const handleKeys = (e) => {
            // 入力欄では、ブラウザ標準の編集(文字の取り消しなど)を妨げない
            if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable) return;
            
            const proj = projectRef.current;
            // Delete / Backspace key
            if (e.key === 'Delete' || e.key === 'Backspace') {
                // ドラッグ中に押されたキー操作は、ドラッグとは別の操作として数える
                endEdit();
                // 進行中のドラッグを中止する(頂点を消すと番号がずれ、続けると別の頂点を動かしてしまう)
                dragEpochRef.current++;
                if (selSpk) {
                    updProj({ speakers: proj.speakers.filter(s => s.id !== selSpk) });
                    setSelSpk(null);
                } else if (selVertex) {
                    const z = proj.zones.find(z => z.id === selVertex.zId);
                    if (z && z.vertices.length > 3) {
                        updProj({ 
                            zones: proj.zones.map(zone => zone.id === selVertex.zId ? 
                                { ...zone, vertices: zone.vertices.filter((_, i) => i !== selVertex.vIdx) } : zone
                            )
                        });
                        setSelVertex(null);
                    }
                }
            }

            // Ctrl + S (Save)
            if ((e.ctrlKey || e.metaKey) && e.key === 's') {
                e.preventDefault();
                saveProjectDirect();
            }

            // Ctrl + Z (元に戻す) / Ctrl + Y または Ctrl + Shift + Z (やり直す)。macOS は Cmd。
            if ((e.ctrlKey || e.metaKey) && !e.altKey) {
                const k = e.key.toLowerCase();
                if (k === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); }
                else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); doRedo(); }
            }
        };
        window.addEventListener('keydown', handleKeys);
        return () => window.removeEventListener('keydown', handleKeys);
    }, [selSpk, selVertex, currentPath]);

    const addZone = () => {
        const id = 'z-' + generateUUID();
        const newZone = { id, name: 'Zone '+(project.zones.length+1), x:2,y:2,width:8,depth:6,height:3,earLevel:1.2, vertices: [{x:2,y:2}, {x:10,y:2}, {x:10,y:8}, {x:2,y:8}] };
        updProj({ zones: [...project.zones, newZone] });
        setActZone(id);
    };

    const deleteZone = (id) => {
        if (project.zones.length <= 1) return;
        const z = project.zones.find(x => x.id === id);
        if (!z) return;
        const newZones = project.zones.filter(x => x.id !== id);
        const newSpeakers = project.speakers.filter(s => 
            !Acoustics.isPointInPolygon(s.x, s.y, z.vertices)
        );
        commit(p => ({ ...p, zones: newZones, speakers: newSpeakers, _ts: Date.now() }));
        setActZone(newZones[0].id);
    };

    // 機種・位置・ゾーンから、プロジェクトのスピーカーオブジェクトを作る(手動配置と自動配置で共通)
    const makeSpeaker = (x, y, m, zone) => {
        const hasHz = !!m.Taps;
        const isBox = m.FormFactor === 'box';
        return {
            id: 's-' + generateUUID(),
            model: m.Model,
            x, y,
            z: zone.height,
            tx: isBox ? x + 2 : x,
            ty: isBox ? y : y,
            tap: hasHz ? parseFloat(m.Taps.split(',')[0]) : m.ProgramPower,
            lowZPower: hasHz ? null : m.ProgramPower,
            enabled: true,
            mode: hasHz ? 'high-z' : 'low-z'
        };
    };

    const addSpk = (x, y, model) => {
        const m = project.library.find(l => l.Model === (model || selModel));
        if (!m) return;
        const zone = project.zones.find(z => Acoustics.isPointInPolygon(x, y, z.vertices)) || project.zones.find(z => z.id === actZone) || project.zones[0];
        const s = makeSpeaker(x, y, m, zone);
        commit(p => ({ ...p, speakers: [...p.speakers, s], _ts: Date.now() }));
        setSelSpk(s.id);
    };

    // 自動配置されたスピーカーの印(再生成時に、手動配置を巻き込まず自動分だけ置き換えるため)
    const autoCountFor = (zoneId) => project.speakers.filter(s => s.auto && s.autoZone === zoneId).length;

    const autoLayoutErrors = {
        'unsupported-model': msg('err.unsupportedModel'),
        'invalid-height': msg('err.invalidHeight'),
        'invalid-radius': msg('err.invalidRadius'),
        'invalid-zone': msg('err.invalidZone'),
        'invalid-option': msg('err.invalidOption'),
        'too-many': msg('err.tooMany')
    };

    const runAutoLayout = (zoneId, { model, mode, pattern, replaceManual }) => {
        const zone = project.zones.find(z => z.id === zoneId);
        const m = project.library.find(l => l.Model === model);
        if (!zone || !m) { showToast(msg('err.selectModel'), 'error'); return; }
        const rad = computeAutoRadius(m, zone, project.frequency || 'broadband');
        if (rad.error) { showToast(autoLayoutErrors[rad.error] || rad.error, 'error'); return; }
        const layout = generateLayout(zone.vertices, { radius: rad.radius, mode, pattern });
        if (layout.error) { showToast(autoLayoutErrors[layout.error] || layout.error, 'error'); return; }

        const placed = layout.points.map(pt => ({ ...makeSpeaker(pt.x, pt.y, m, zone), auto: true, autoZone: zoneId }));
        // 同じゾーンの自動配置分は必ず置き換える。手動配置分は指定時のみ。他ゾーンの自動配置分は触らない。
        // 1 回の更新で反映する(将来 Undo を入れたとき 1 操作になる)
        updProj({ speakers: mergeAutoLayout(projectRef.current.speakers, placed, zone, zoneId, replaceManual) });
        setSelSpk(null);

        const ev = evaluateLayout({ vertices: zone.vertices, speakers: placed, library: project.library, height: parseFloat(zone.height), earLevel: parseFloat(zone.earLevel), radius: rad.radius, frequency: project.frequency || 'broadband' });
        const sd = isFinite(ev.stdDev) ? ev.stdDev.toFixed(1) : msg('toast.noSigma');
        showToast(msg('toast.placed', { n: placed.length, spacing: layout.spacing.toFixed(2), coverage: (100 * (ev.coverage ?? 0)).toFixed(0), sigma: sd }), 'success');
    };

    const clearAutoLayout = (zoneId) => {
        const n = projectRef.current.speakers.filter(s => s.auto && s.autoZone === zoneId).length;
        if (n === 0) return;
        updProj({ speakers: projectRef.current.speakers.filter(s => !(s.auto && s.autoZone === zoneId)) });
        setSelSpk(null);
        showToast(msg('toast.cleared', { n }), 'info');
    };

    const probeValue = useMemo(() => {
        const p = project.probes[0];
        const zone = project.zones.find(z => Acoustics.isPointInPolygon(p.x, p.y, z.vertices)) || project.zones[0];
        const zoneSpeakers = project.speakers.filter(s => 
            s.enabled !== false && Acoustics.isPointInPolygon(s.x, s.y, zone.vertices)
        );
        const placedModels = Array.from(new Set(zoneSpeakers.map(s => s.model)));
        const modelSpecs = placedModels.map(name => project.library.find(l => l.Model === name)).filter(Boolean);
        if (modelSpecs.length === 0) return { spl: null, snr: null, fidelity: 'probe.none', fidColor: 'var(--fidelity-none)', rollOff: '0.0', effResponseMax: 0, effRangeMax: 0, sysResMin: 0, sysRanMin: 0 };

        const spls = zoneSpeakers.map(s => {
            if (!Acoustics.hasLineOfSight(s.x, s.y, p.x, p.y, zone.vertices)) return -Infinity;
            return Acoustics.getContribution(s, project.library.find(l => l.Model === s.model), p.x, p.y, zone.height, zone.earLevel, 'broadband');
        });
        const total = Acoustics.sumSPL(spls);

        const fullRangeSpeakers = zoneSpeakers.filter(s => {
            const m = project.library.find(l => l.Model === s.model);
            return m && m.Type !== 'subwoofer';
        });

        // 文そのものではなく、文言のキーを持つ(言語を切り替えても計算し直さない)
        let fidelity = 'probe.subOnly'; let fidColor = 'var(--fidelity-none)';
        let rollOff = 0;
        let total1k = 0, total4k = 0;

        if (fullRangeSpeakers.length > 0) {
            const spls1k = fullRangeSpeakers.map(s => {
                if (!Acoustics.hasLineOfSight(s.x, s.y, p.x, p.y, zone.vertices)) return -Infinity;
                return Acoustics.getContribution(s, project.library.find(l => l.Model === s.model), p.x, p.y, zone.height, zone.earLevel, 'f1k');
            });
            const spls2k = fullRangeSpeakers.map(s => {
                if (!Acoustics.hasLineOfSight(s.x, s.y, p.x, p.y, zone.vertices)) return -Infinity;
                return Acoustics.getContribution(s, project.library.find(l => l.Model === s.model), p.x, p.y, zone.height, zone.earLevel, 'f2k');
            });
            const spls4k = fullRangeSpeakers.map(s => {
                if (!Acoustics.hasLineOfSight(s.x, s.y, p.x, p.y, zone.vertices)) return -Infinity;
                return Acoustics.getContribution(s, project.library.find(l => l.Model === s.model), p.x, p.y, zone.height, zone.earLevel, 'f4k');
            });
            total1k = Acoustics.sumSPL(spls1k);
            const total2k = Acoustics.sumSPL(spls2k);
            total4k = Acoustics.sumSPL(spls4k);
            rollOff = Math.max(total1k - total2k, total1k - total4k);

            fidelity = 'probe.full'; fidColor = 'var(--fidelity-full)';
            if (rollOff > 3)  { fidelity = 'probe.good';     fidColor = 'var(--fidelity-good)'; }
            if (rollOff > 6)  { fidelity = 'probe.muffled';  fidColor = 'var(--fidelity-muffled)'; }
            if (rollOff > 10) { fidelity = 'probe.poor';     fidColor = 'var(--fidelity-poor)'; }
            if (rollOff > 15) { fidelity = 'probe.veryPoor'; fidColor = 'var(--fidelity-very-poor)'; }
        }

        const catalogResMax = Math.max(...modelSpecs.map(m => m.FreqResponse?.max || 16000));
        const catalogRanMax = Math.max(...modelSpecs.map(m => m.FreqRange?.max || 20000));
        const shiftFactor = Math.pow(2, -Math.max(0, rollOff) / 6);
        
        return { 
            spl: isFinite(total) ? total.toFixed(1) : null, 
            snr: isFinite(total) ? (total - (parseFloat(project.ambientNoise) || 0)).toFixed(1) : null,
            fidelity, fidColor, rollOff: rollOff.toFixed(1),
            effResponseMax: Math.round(catalogResMax * shiftFactor),
            effRangeMax: Math.round(catalogRanMax * shiftFactor),
            sysResMin: Math.min(...modelSpecs.map(m => m.FreqResponse?.min || 80)),
            sysRanMin: Math.min(...modelSpecs.map(m => m.FreqRange?.min || 60))
        };
    }, [project.speakers, project.probes, project.zones, project.ambientNoise, project.library]);

    // Go Native dialog actions
    const selectBlueprintFile = () => {
        Backend.SelectFile(t('ask.pickBlueprint'), t('ask.imageFiles'), "*.png;*.jpg;*.jpeg;*.gif;*.bmp").then(path => {
            if (!path) return;
            // Simply store the absolute path. It will be copied and converted to relative on save.
            updProj({ blueprintUrl: path });
            showToast(msg('toast.blueprintSelected'), "success");
        }).catch(err => {
            console.error(err);
            showToast(msg('err.selectBlueprint', { e: errorDetail(err) }), "error");
        });
    };

    // 名前の一覧。多いときは先頭の max 件だけにする
    const shortList = (names, max) => names.length > max
        ? msg('toast.andMore', { names: names.slice(0, max).join(', '), n: names.length - max })
        : names.join(', ');

    const warnConflicts = (conflicts) => {
        if (!conflicts.length) return;
        showToast(msg('toast.projectSpecs', { names: shortList(conflicts, 5) }), "info", 12000);
    };

    // 手元のライブラリを読み込んだ(読み直した)とき: 配置済みの機種の仕様は、プロジェクトのものを保つ
    const applyLocalLibrary = (lib) => {
        localLibRef.current = lib;
        const p = projectRef.current;
        const used = p.speakers.map(s => s.model);
        const r = resolveProjectLibrary(lib, p.library.filter(m => used.includes(m.Model)), used);
        replaceProject({ ...p, library: r.library });
        if (r.library.length > 0) setSelModel(r.library[0].Model);
        warnConflicts(r.conflicts);
    };

    // 読み込んだプロジェクトに切り替える(ダイアログ・最近のファイル・ドラッグ&ドロップで共通)。path が空なら未保存として扱う
    const openProject = (parsed, path) => {
        const data = validateAndSanitizeProject(parsed);
        const { library, added, conflicts } = resolveProjectLibrary(localLibRef.current, data.library, data.speakers.map(s => s.model));
        // 手元に無い機種は、ライブラリにも追加する(ファイルとして既にあれば上書きしない)
        runLibraryOp(async () => {
            const { saved, failed } = await saveSpeakers(added, Backend.AddMissingSpeaker);
            localLibRef.current = upsertSpeakers(localLibRef.current, saved);
            failed.forEach(f => console.error("Failed to auto-save loaded speaker:", f.spk.Model, f.error));
            if (failed.length) showToast(msg('err.saveProjectSpeakers', { n: failed.length, e: errorDetail(failed[0].error) }), "error");
        });
        sessionRef.current++;
        switchProject({ ...data, library, _ts: Date.now() });
        setCurrentPath(path);
        setActZone(data.zones[0].id);
        setCenterToken(t => t + 1);
        warnConflicts(conflicts);
    };

    // ライブラリのファイル操作は、画面の一覧へ反映し終えるまで1つずつ行う
    // (並行すると、先に始めて後から終わった操作が、新しい内容を画面の上だけ古い内容へ戻してしまう)
    const runLibraryOp = (op) => {
        const running = libraryChainRef.current.then(op);
        libraryChainRef.current = running.catch(() => {});
        return running;
    };

    // Load project via Go dialog
    const loadProject = (path = '') => {
        Backend.LoadProject(path).then(res => {
            if (!res || !res.data) return;
            // ファイルが選ばれた後で確認する(ダイアログをキャンセルしたときは聞かない)
            if (!confirmDiscard()) return;
            try {
                openProject(JSON.parse(res.data), res.path);
                refreshRecentFiles();
                showToast(msg('toast.loaded'), "success");
            } catch (err) {
                showToast(msg('err.parseProject', { e: errorDetail(err) }), "error");
            }
        }).catch(err => {
            if (err && err.toString().includes("cancel")) return;
            showToast(msg('err.loadProject', { e: errorDetail(err) }), "error");
        });
    };

    // Save project helper
    const saveProjectToFile = (path) => {
        // キーボードショートカットの古いクロージャから呼ばれても最新状態を保存するため、Ref から読む
        const project = projectRef.current;
        const usedModels = Array.from(new Set(project.speakers.map(s => s.model)));
        const savedLibrary = (project.library || []).filter(m => usedModels.includes(m.Model));
        const projectToSave = { ...project, library: savedLibrary };
        const dataStr = JSON.stringify(projectToSave, null, 2);
        const session = sessionRef.current;
        const seq = ++saveSeqRef.current;
        // 保存を始める時点で、連続入力のまとめを区切る。保存中の編集は別の操作になり、保存時点へ戻れる。
        histRef.current = breakCoalescing(histRef.current);
        const blueprintAtSave = project.blueprintUrl;
        // 保存要求は順番に実行する。同じファイルへの保存が並行すると、古い内容の書込みが後から完了して上書きし得るため。
        // 前の保存が成功しても失敗しても、次の保存は実行する。
        const sourcePath = currentPathRef.current;
        // 保存中の図面を指す参照。先に終わった保存で参照の形が変わったら、それに合わせて更新される
        const op = { base: sourcePath, ref: blueprintAtSave };
        pendingSavesRef.current.add(op);
        const run = () => Backend.SaveProject(path, dataStr, sourcePath);
        const saving = saveChainRef.current.then(run, run);
        saveChainRef.current = saving.catch(() => {});
        saving.then(result => {
            const savedPath = result?.path;
            if (!savedPath) return;
            if (result.warning) showToast(errorDetail(result.warning), "error", 12000);
            // 保存中に別プロジェクトへ切り替わっていたら、保存先パスなどを現在の状態へ反映しない
            // (反映すると、次の Ctrl+S が別プロジェクトの内容で元ファイルを上書きしてしまう)
            if (session !== sessionRef.current) {
                refreshRecentFiles();
                showToast(msg('toast.savedOther'), "info");
                return;
            }
            // 続けて別の保存先へ保存した場合、完了の順序が入れ替わっても、新しい保存の結果を優先する
            if (seq < appliedSaveRef.current) {
                refreshRecentFiles();
                showToast(msg('toast.savedEarlier'), "info");
                return;
            }
            appliedSaveRef.current = seq;
            // 保存すると、図面の参照は保存先を基準にした相対パスに変わる。保存した内容・現在の状態・元に戻す履歴の
            // 全てを新しい参照に揃える(揃えないと、別のフォルダへ保存した後に元に戻したとき、図面を開けない)
            const rebaseCurrent = (p) => ({ ...p, blueprintUrl: rebaseBlueprint(p.blueprintUrl, {
                oldPath: currentPathRef.current, sourcePath: op.base, newPath: savedPath, before: op.ref, after: result.blueprintUrl
            }) });
            // 保存した内容を「未保存の基準点」にする(保存中に行われた編集は、未保存のまま残る)
            savedRef.current = { ...snapshotOf(project), blueprintUrl: result.blueprintUrl || blueprintAtSave };
            // 保存をはさんで、連続入力のまとめを区切る(保存時点の状態へ確実に戻れるように)
            histRef.current = mapHistory(breakCoalescing(histRef.current), rebaseCurrent);
            replaceProject(rebaseCurrent(projectRef.current));
            const done = { base: op.base, ref: op.ref, newPath: savedPath, after: result.blueprintUrl };
            pendingSavesRef.current.forEach(other => { if (other !== op) Object.assign(other, followSave(other, done)); });
            setCurrentPath(savedPath);
            bumpHist();
            refreshRecentFiles();
            showToast(msg('toast.saved'), "success");
        }).catch(err => {
            if (err && err.toString().includes("cancel")) return;
            showToast(msg('err.saveProject', { e: errorDetail(err) }), "error");
        }).finally(() => pendingSavesRef.current.delete(op));
    };

    const saveProjectDirect = () => {
        saveProjectToFile(currentPathRef.current);
    };

    const saveProjectAs = () => {
        saveProjectToFile("");
    };

    const resetProject = () => {
        if (!confirmDiscard()) return;
        const name = window.prompt(say('ask.projectName'), 'New Project');
        if (name === null) return;
        const newZoneId = 'z-' + generateUUID();
        sessionRef.current++;
        switchProject({
            ...projectRef.current, library: localLibRef.current, projectName: name || 'New Project', blueprintUrl: null, frequency: 'broadband', ambientNoise: 40, gridSize: 0.2, showHeatmap: true,
            speakers: [], zones: [{ id: newZoneId, name: 'Zone 1', x: 0, y: 0, width: 10, depth: 10, height: 2.7, earLevel: 1.2, vertices: [{x:0, y:0}, {x:10, y:0}, {x:10, y:10}, {x:0, y:10}] }],
            probes: [{ id: 'p1', name: 'Measure', x: 5, y: 5 }], _ts: Date.now()
        });
        setActZone(newZoneId);
        setCurrentPath('');
        setBlueprintDisplayUrl(null);
        setDisp('spl'); 
        setSelSpk(null); 
        setCenterToken(t => t + 1);
    };

    // Go API Speaker library handlers passed to components
    // いずれも、ファイルへの保存に成功した分だけを画面の一覧へ反映する。完了時点の最新の一覧に重ねる。
    const updateLibrary = (fn) => {
        localLibRef.current = fn(localLibRef.current);
        replaceProject({ ...projectRef.current, library: fn(projectRef.current.library) });
    };

    // 1件でも複数件(CSV の取り込み)でも使う。全て保存できたら true
    const handleSaveSpeakers = (items) => runLibraryOp(async () => {
        const { saved, failed } = await saveSpeakers(items, Backend.SaveSpeaker);
        if (saved.length) {
            updateLibrary(lib => upsertSpeakers(lib, saved));
            showToast(saved.length === 1 ? msg('toast.speakerSaved', { name: saved[0].Model }) : msg('toast.speakersSaved', { n: saved.length }), "success");
        }
        if (failed.length) {
            failed.forEach(f => console.error("Failed to save speaker file:", f.spk.Model, f.error));
            showToast(msg('err.saveSpeakers', { names: shortList(failed.map(f => `"${f.spk.Model}"`), 3), e: errorDetail(failed[0].error) }), "error");
        }
        return failed.length === 0;
    });

    const handleRenameSpeaker = (oldModel, spk) => runLibraryOp(async () => {
        try {
            await Backend.RenameSpeaker(oldModel, spk);
        } catch (err) {
            console.error("Failed to rename speaker:", err);
            showToast(msg('err.renameSpeaker', { name: oldModel, e: errorDetail(err) }), "error");
            return false;
        }
        // 配置済みのスピーカーと、元に戻す履歴の中の機種名も付け替える(古い名前のままだと、仕様が見つからず図から消える)
        const rename = (p) => ({ ...p, speakers: renamePlacedModel(p.speakers, oldModel, spk.Model) });
        histRef.current = mapHistory(histRef.current, rename);
        replaceProject(rename(projectRef.current));
        updateLibrary(lib => renameInLibrary(lib, oldModel, spk));
        setSelModel(cur => cur === oldModel ? spk.Model : cur);
        bumpHist();
        showToast(msg('toast.renamed', { from: oldModel, to: spk.Model }), "success");
        return true;
    });

    const handleDeleteSpeaker = (model) => runLibraryOp(async () => {
        try {
            await Backend.DeleteSpeaker(model);
        } catch (err) {
            console.error("Failed to delete speaker file:", err);
            showToast(msg('err.deleteSpeaker', { e: errorDetail(err) }), "error");
            return false;
        }
        updateLibrary(lib => removeFromLibrary(lib, model));
        showToast(msg('toast.deleted', { name: model }), "success");
        return true;
    });

    const handleSelectFolder = () => {
        Backend.SelectSpeakersFolder().then(newPath => {
            if (!newPath) return; // cancelled
            
            // Reload speaker library
            runLibraryOp(async () => {
                applyLocalLibrary((await Backend.GetLibrary()) || []);
                showToast(msg('toast.folderChanged'), "success");
            }).catch(err => {
                console.error("Failed to reload library:", err);
                showToast(msg('err.reloadLibrary', { e: errorDetail(err) }), "error");
            });
        }).catch(err => {
            if (err && err.toString().includes("cancel")) return;
            showToast(msg('err.selectFolder', { e: errorDetail(err) }), "error");
        });
    };

    // Global drag & drop handler for external file imports (Projects, Speaker specs)
    const handleGlobalDrop = (e) => {
        e.preventDefault();
        const files = e.dataTransfer.files;
        if (!files || files.length === 0) return;

        const file = files[0];
        const ext = file.name.split('.').pop().toLowerCase();

        if (ext === 'json') {
            const reader = new FileReader();
            reader.onload = (ev) => {
                try {
                    const parsed = JSON.parse(ev.target.result);
                    if (parsed.projectName && parsed.zones) {
                        // It's a project file! Load it.
                        const confirmLoad = window.confirm(say('ask.loadProject', { name: parsed.projectName }));
                        if (!confirmLoad) return;
                        if (!confirmDiscard()) return;
                        
                        // Wails browser sandbox cannot retrieve full path from dropped HTML5 File,
                        // so we treat it as unsaved (no path) for safety, prompting Save As later.
                        openProject(parsed, '');
                    } else if (parsed.Model && parsed.Sensitivity) {
                        // It's a speaker model! Import it.
                        const confirmImport = window.confirm(say('ask.importSpeaker', { name: parsed.Model }));
                        if (!confirmImport) return;

                        handleSaveSpeakers([parsed]);
                    } else {
                        showToast(msg('err.unknownJson'), "error");
                    }
                } catch (err) {
                    showToast(msg('err.parseJson', { e: errorDetail(err) }), "error");
                }
            };
            reader.readAsText(file);
        } else if (ext === 'csv') {
            // Forward to CSV import
            const confirmCSV = window.confirm(say('ask.importCsv', { file: file.name }));
            if (!confirmCSV) return;
            
            const reader = new FileReader();
            reader.onload = (ev) => {
                try {
                    const newLib = parseSpeakersCSV(ev.target.result);
                    if (newLib.length) handleSaveSpeakers(newLib);
                } catch (err) {
                    showToast(msg('err.parseCsv', { e: errorDetail(err) }), "error");
                }
            };
            reader.readAsText(file);
        }
    };

    const toggleProbePopup = useCallback(() => setShowProbePopup(v => !v), []);

    const [isPrinting, setIsPrinting] = useState(false);
    const handlePrint = () => {
        setIsPrinting(true);
        setTimeout(() => { window.print(); setIsPrinting(false); }, 500);
    };

    // 広い部屋では、画面が固まらないよう升目を自動で粗くする(設定値は変えず、粗くしたことを凡例に出す)
    const heat = useMemo(
        () => fitHeatmapStep(project.zones, project.speakers, project.gridSize, isPrinting ? PRINT_BUDGET : DRAW_BUDGET),
        [project.zones, project.speakers, project.gridSize, isPrinting]
    );

    // Override blueprint Url on Canvas with DisplayUrl
    const canvasProject = { ...project, blueprintUrl: blueprintDisplayUrl };

    return h('div', { 
        className: 'app-container',
        onDragOver: (e) => e.preventDefault(),
        onDrop: handleGlobalDrop
    },
        // Print layout
        h('div', { className: 'print-only' },
            h('h1', { style: { textAlign: 'center', marginBottom: '30px', borderBottom: '2px solid var(--print-rule)', paddingBottom: '10px' } }, project.projectName || t('report.title')),
            h('div', { style: { display: 'flex', justifyContent: 'flex-start', marginBottom: '30px' } },
                h('div', null, h('b', null, t('report.date')), new Date().toLocaleDateString(dateLocale(lang, navigator.languages))),
                currentPath && h('div', { style: { marginLeft: '30px' } }, h('b', null, t('report.file')), currentPath.split(/[\\/]/).pop())
            ),
            h('h2', { style: { fontSize: '1.2rem', marginBottom: '10px' } }, t('report.equipment')),
            h('table', { style: { width: '100%', borderCollapse: 'collapse', marginBottom: '30px' } },
                h('thead', null, h('tr', null, 
                    ['report.model', 'report.qty', 'report.sensitivity', 'report.setting'].map(key => h('th', { key, style: { border: '1px solid var(--print-rule)', padding: '8px', textAlign: 'left', backgroundColor: 'var(--print-table-head)' } }, t(key)))
                )),
                h('tbody', null, Object.values(project.speakers.reduce((acc, s) => {
                    const m = project.library.find(l => l.Model === s.model);
                    const lowZVal = s.lowZPower !== null && s.lowZPower !== undefined ? s.lowZPower : (m ? m.ProgramPower : 0);
                    const key = s.mode === 'low-z' 
                        ? `${s.model}-low-z-${lowZVal}`
                        : `${s.model}-high-z-${s.tap}`;
                    if (!acc[key]) {
                        acc[key] = { 
                            model: s.model, 
                            qty: 0, 
                            sens: m ? (m.Sensitivity || 0) : 0, 
                            tap: s.mode === 'low-z' ? `Low-Z (${lowZVal}W)` : `${s.tap}W` 
                        };
                    }
                    acc[key].qty++; return acc;
                }, {})).map(item => h('tr', { key: `${item.model}-${item.tap}` },
                    h('td', { style: { border: '1px solid var(--print-rule)', padding: '8px' } }, item.model),
                    h('td', { style: { border: '1px solid var(--print-rule)', padding: '8px' } }, item.qty),
                    h('td', { style: { border: '1px solid var(--print-rule)', padding: '8px' } }, item.sens, ' dB'),
                    h('td', { style: { border: '1px solid var(--print-rule)', padding: '8px' } }, item.tap)
                )))
            ),
            h('div', { style: { marginTop: '30px', marginBottom: '10px' } }, h('b', null, t('report.heatmap')))
        ),
        
        // Desktop Layout Header
        h('header', { className: 'app-header no-print' },
            h('h1', null, h('span', { className: 'app-title' }, 'CeilingSpeakerCalculator'), h('span', { className: 'version-badge' }, 'v1.1.0 Desktop'),
                dirty && h('span', { className: 'unsaved-badge', title: t('app.unsavedTitle') }, t('app.unsaved'))),
            h('div', { className: 'header-actions' },
                h('div', { className: 'interaction-toggle' },
                    h('button', { className: interactionMode === 'select' ? 'active' : '', onClick: () => setInteractionMode('select'), title: t('app.select') }, Icon('mouse')),
                    h('button', { className: interactionMode === 'calibrate' ? 'active' : '', onClick: () => setInteractionMode('calibrate'), title: t('app.calibrate') }, Icon('ruler')),
                    h('button', { onClick: () => setCenterToken(t => t + 1), title: t('app.center') }, Icon('maximize'))
                ),
                h('div', { className: 'interaction-toggle' },
                    h('button', { onClick: doUndo, disabled: !canUndo(histRef.current), title: t('app.undo') }, '↶'),
                    h('button', { onClick: doRedo, disabled: !canRedo(histRef.current), title: t('app.redo') }, '↷')
                ),
                h('div', { className: 'divider' }),
                h('button', { className: 'btn-secondary', onClick: resetProject, title: t('app.newTitle') }, Icon('plus'), ' ', t('app.new')),
                h('button', { className: 'btn-secondary', onClick: saveProjectDirect, title: t('app.saveTitle') }, Icon('save'), ' ', t(currentPath ? 'app.save' : 'app.saveEllipsis')),
                h('button', { className: 'btn-secondary', onClick: saveProjectAs, title: t('app.saveAs') }, t('app.saveAs')),
                h('button', { className: 'btn-secondary', onClick: () => loadProject(''), title: t('app.loadTitle') }, t('app.load')),
                h('button', { className: 'btn-primary', onClick: handlePrint }, t('app.report')),
                h('div', { style: { display: 'flex', gap: '4px' } },
                    h('button', { className: 'btn-primary btn-accent', onClick: selectBlueprintFile }, t('app.blueprint')),
                    project.blueprintUrl && h('button', { className: 'btn-primary btn-danger', title: t('app.removeBlueprint'), onClick: () => updProj({ blueprintUrl: null }) }, '×')
                )
            )
        ),
        
        h('main', { className: 'app-main' },
            h('aside', { className: 'app-sidebar no-print' },
                h('div', { className: 'sidebar-tabs' },
                    h('button', { className: tab === 'room' ? 'active' : '', onClick: () => setTab('room'), title: t('app.tabRoom') }, Icon('settings')),
                    h('button', { className: tab === 'library' ? 'active' : '', onClick: () => setTab('library'), title: t('app.tabLibrary') }, Icon('speaker')),
                    h('button', { className: 'lang-switch', onClick: switchLang, title: t('app.switchLangTitle') }, t('app.switchLang'))
                ),
                h('div', { className: 'sidebar-content' },
                    tab === 'room' ? h(RoomPanel, { t, project, updProj, updZone, addZone, deleteZone, actZone, setActZone, disp, setDisp, selSpk, setSelSpk, library: project.library, probeValue, selModel, onAutoLayout: runAutoLayout, onClearAutoLayout: clearAutoLayout, autoCountFor }) : h(LibraryPanel, { t, selModel, setSelModel, library: project.library, onSaveSpeakers: handleSaveSpeakers, onRenameSpeaker: handleRenameSpeaker, onDeleteSpeaker: handleDeleteSpeaker, wailsMode: true, onOpenFolder: () => Backend.OpenSpeakersFolder().catch(err => console.error("Failed to open speakers folder:", err)), onSelectFolder: handleSelectFolder })
                )
            ),
            h('section', { className: 'app-canvas-container' },
                // Startup project selection list
                !currentPath && project.speakers.length === 0 && recentFiles.length > 0 && h('div', { className: 'startup-pane' },
                    h('div', { className: 'recent-list' },
                        h('h3', null, t('app.recent')),
                        recentFiles.map(path => h('div', { 
                            key: path, 
                            className: 'recent-item',
                            onClick: () => loadProject(path)
                        },
                            h('div', { className: 'path-title' }, path.split(/[\\/]/).pop()),
                            h('div', { className: 'path-desc' }, path)
                        ))
                    )
                ),
                h('div', { className: 'probe-info' + (showProbePopup ? '' : ' hidden') },
                    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' } },
                        h('b', { style: { fontSize: '0.9rem', color: 'var(--accent-color)' } }, t('probe.title')),
                        h('button', { style: { background: 'none', border: 'none', color: 'var(--probe-close)', opacity: 0.5, cursor: 'pointer', fontSize: '1.2rem' }, onClick: () => setShowProbePopup(false) }, '×')
                    ),
                    h('div', { style: { display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 12px' } },
                        h('span', { style: { opacity: 0.7 } }, 'SPL:'), h('span', { style: { color: 'var(--probe-spl)', fontWeight: 'bold' } }, probeValue.spl === null ? t('probe.noLevel') : probeValue.spl + ' dB'),
                        h('span', { style: { opacity: 0.7 } }, 'SNR:'), h('span', { style: { color: 'var(--probe-snr)', fontWeight: 'bold' } }, probeValue.snr === null ? t('probe.noLevel') : probeValue.snr + ' dB'),
                        h('span', { style: { opacity: 0.7, gridColumn: '1 / -1', height: '1px', background: 'var(--probe-divider)', margin: '4px 0' } }),
                        h('span', { style: { opacity: 0.7 } }, t('probe.fidelity')), h('span', { style: { color: probeValue.fidColor, fontWeight: 'bold' } }, t(probeValue.fidelity)),
                        h('span', { style: { opacity: 0.7 } }, t('probe.response')), h('span', { style: { fontWeight: 'bold' } }, `${probeValue.sysResMin} - ${probeValue.effResponseMax >= 1000 ? (probeValue.effResponseMax/1000).toFixed(1) + 'k' : probeValue.effResponseMax}Hz`),
                        h('span', { style: { opacity: 0.7 } }, t('probe.range')), h('span', { style: { opacity: 0.8, fontSize: '0.8rem' } }, `${probeValue.sysRanMin} - ${probeValue.effRangeMax >= 1000 ? (probeValue.effRangeMax/1000).toFixed(1) + 'k' : probeValue.effRangeMax}Hz`)
                    )
                ),
                h('div', { className: 'heatmap-legend no-print' },
                    h('div', { style: { fontSize: '0.65rem', marginBottom: '8px', textAlign: 'center', fontWeight: 'bold', color: 'var(--accent-color)' } }, disp === 'spl' ? 'SPL (dB)' : 'SNR (dB)'),
                    h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
                        h('div', { className: 'legend-bar', style: { background: legendGradient() } }),
                        h('div', { className: 'legend-labels' }, (() => {
                            const splMin = project.heatmapRange?.min ?? 60;
                            const splMax = project.heatmapRange?.max ?? 100;
                            const snrMin = project.snrRange?.min ?? 5;
                            const snrMax = project.snrRange?.max ?? 40;
                            const lMax = disp === 'snr' ? snrMax : splMax;
                            const lMin = disp === 'snr' ? snrMin : splMin;
                            // 上(最大)から下(最小)へ 5 目盛り
                            return [1, 0.75, 0.5, 0.25, 0].map(r =>
                                h('span', { key: r }, Math.round(lMin + (lMax - lMin) * r))
                            );
                        })())
                    )
                ),
                project.showHeatmap && heat.coarsened && h('div', { className: 'heatmap-note' },
                    t('canvas.coarseGrid', { size: heat.step < 10 ? Math.round(heat.step * 100) + ' cm' : Math.round(heat.step) + ' m' })),
                h(Canvas, { t, project: canvasProject, onEditStart: beginEdit, onEditEnd: endEdit, updProj, updZone, interactionMode, addSpk, actZone, setActZone, selSpk, setSelSpk, selVertex, setSelVertex, disp, library: project.library, isPrinting, centerToken, dragEpochRef, heatStep: heat.step, onProbeClick: toggleProbePopup })
            )
        ),

        // Toast Container
        h('div', { className: 'toast-container no-print' },
            toasts.map(toast => h('div', { key: toast.id, className: `toast toast-${toast.type}` }, render(lang, toast.message)))
        )
    );
};

export default App;
