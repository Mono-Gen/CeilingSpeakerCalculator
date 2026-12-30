import React, { useState, useEffect, useRef } from 'react';
import Icon from '../assets/icons.jsx';
import Acoustics from '../acoustics.js';
import { heatColor } from '../utils/palette.js';
import { readCanvasColors } from '../utils/canvasColors.js';
import { activeSpeakersIn } from '../utils/heatmapGrid.js';
import { keepCenter } from '../utils/canvasView.js';
import { effectiveEarHeight, effectiveMountHeight } from '../utils/mountHeight.js';
import { getSpeakerPower } from '../utils/speakerPower.js';

const h = React.createElement;

export const Canvas = ({ t, project, updProj, updZone, interactionMode, addSpk, actZone, setActZone, selSpk, setSelSpk, selVertex, setSelVertex, disp, library, isPrinting, centerToken, dragEpochRef, heatStep, onProbeClick, onEditStart, onEditEnd }) => {
    const canvasRef = useRef(null);
    const [view, setView] = useState({ x: 100, y: 100 });
    const [size, setSize] = useState(null);
    const sizeRef = useRef(null);
    const [drag, setDrag] = useState(null);
    const [img, setImg] = useState(null);
    const [mPos, setMPos] = useState({ x: 0, y: 0 });
    const [hover, setHover] = useState(null);
    // 図面の色は、表示するときに1回だけ CSS から読み取る
    const [colors] = useState(() => {
        const style = getComputedStyle(document.documentElement);
        return readCanvasColors(name => style.getPropertyValue(name));
    });
    // 図面の文字も、画面と同じフォント(日本語を含む)で描く
    const [fontFamily] = useState(() => getComputedStyle(document.body).fontFamily);

    // キャンバスの外でマウスボタンを離しても、ドラッグを終了する(戻ってきたとき、押していないのに動かないように)
    useEffect(() => {
        const up = () => setDrag(null);
        window.addEventListener('mouseup', up);
        return () => window.removeEventListener('mouseup', up);
    }, []);

    // このドラッグを始めたときの番号。元に戻す/やり直すで番号が進んでいたら、ドラッグは無効
    const dragStartEpoch = useRef(0);
    const isStaleDrag = () => dragStartEpoch.current !== dragEpochRef.current;

    const scale = project.pixelsPerMeter * project.zoom;

    useEffect(() => {
        const c = canvasRef.current;
        if (c && c.parentElement) {
            const cw = c.parentElement.clientWidth;
            const ch = c.parentElement.clientHeight;
            if (cw === 0 || ch === 0) return;

            // Calculate bounding box of all zones to center everything
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            project.zones.forEach(z => {
                const bb = Acoustics.getBoundingBox(z.vertices);
                minX = Math.min(minX, bb.minX);
                minY = Math.min(minY, bb.minY);
                maxX = Math.max(maxX, bb.maxX);
                maxY = Math.max(maxY, bb.maxY);
            });
            const totalW = maxX - minX;
            const totalH = maxY - minY;

            // Determine optimal zoom to fit everything with 20% padding
            const sToFit = Math.min(cw / (totalW * project.pixelsPerMeter * 1.2), ch / (totalH * project.pixelsPerMeter * 1.2));
            const newZoom = Math.max(0.1, Math.min(2, sToFit));
            updProj({ zoom: newZoom });

            const s = project.pixelsPerMeter * newZoom;
            setView({ 
                x: (cw - totalW * s) / 2 - minX * s, 
                y: (ch - totalH * s) / 2 - minY * s 
            });
        }
    }, [centerToken]);

    // 窓の大きさなどで表示領域が変わったら描き直す(描き直さないと、前の大きさの図が引き伸ばされる)。
    // 印刷中は紙用の配置に変わるため監視を止める。監視の開始時にも 1 回呼ばれるので、その間の変化は印刷後に反映される。
    useEffect(() => {
        const box = canvasRef.current?.parentElement;
        if (!box || isPrinting) return;
        const observer = new ResizeObserver(() => {
            const prev = sizeRef.current;
            const next = { width: box.clientWidth, height: box.clientHeight };
            // 最小化などで表示領域がなくなった間は、前の大きさを覚えておく
            if (next.width === 0 || next.height === 0) return;
            if (prev && prev.width === next.width && prev.height === next.height) return;
            sizeRef.current = next;
            if (prev) setView(v => keepCenter(v, prev, next));
            setSize(next);
        });
        observer.observe(box);
        return () => observer.disconnect();
    }, [isPrinting]);

    const w2s = (wx, wy) => ({ x: view.x + wx * scale, y: view.y + wy * scale });
    const s2w = (sx, sy) => ({ x: (sx - view.x) / scale, y: (sy - view.y) / scale });

    useEffect(() => { 
        if (!project.blueprintUrl) { setImg(null); return; }
        // 古い画像の onload が新しい図面を上書きしないよう、破棄フラグを持つ
        let cancelled = false;
        const i = new Image(); i.src = project.blueprintUrl; i.onload = () => { if (!cancelled) setImg(i); };
        return () => { cancelled = true; };
    }, [project.blueprintUrl]);

    useEffect(() => {
        const c = canvasRef.current;
        const wheel = (e) => {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 1.1 : 0.9;
            const r = c.getBoundingClientRect();
            const wx = (e.clientX - r.left - view.x) / (project.pixelsPerMeter * project.zoom);
            const wy = (e.clientY - r.top - view.y) / (project.pixelsPerMeter * project.zoom);
            const nz = Math.max(0.1, Math.min(10, project.zoom * delta));
            updProj({ zoom: nz });
            const ns = project.pixelsPerMeter * nz;
            setView({ x: (e.clientX - r.left) - wx * ns, y: (e.clientY - r.top) - wy * ns });
        };
        c.addEventListener('wheel', wheel, { passive: false });
        return () => c.removeEventListener('wheel', wheel);
    }, [project.zoom, project.pixelsPerMeter, view]);

    const getEASEColor = (val, min, max) => heatColor(val, min, max, 0.5);

    useEffect(() => {
        const c = canvasRef.current; if (!c) return;
        const ctx = c.getContext('2d');
        c.width = c.parentElement.clientWidth; c.height = c.parentElement.clientHeight;
        ctx.clearRect(0, 0, c.width, c.height);
        if (img) ctx.drawImage(img, view.x, view.y, img.width * project.zoom, img.height * project.zoom);

        // Performance Optimization: skip heavy heatmap calculation during drag
        const isHeavyDrag = drag && ['spk', 'move', 'resize', 'cal', 'vertex'].includes(drag.type);
        const speakerZones = new Map(project.speakers.map(s => [s, Acoustics.getSpeakerZone(s, project.zones)]));

        project.zones.forEach(z => {
            const bb = Acoustics.getBoundingBox(z.vertices);
            const pos = w2s(bb.minX, bb.minY);
            const zw = (bb.maxX - bb.minX) * scale;
            const zd = (bb.maxY - bb.minY) * scale;
            
            // Heatmap (Conditional)
            if (project.showHeatmap && !isHeavyDrag) {
                const step = heatStep;
                const hMin = disp === 'snr' ? (project.snrRange?.min ?? 5)  : (project.heatmapRange?.min ?? 60);
                const hMax = disp === 'snr' ? (project.snrRange?.max ?? 40) : (project.heatmapRange?.max ?? 100);
                const zoneSpeakers = activeSpeakersIn(z, project.speakers);
                for (let x = bb.minX; x <= bb.maxX; x += step) {
                    for (let y = bb.minY; y <= bb.maxY; y += step) {
                        const px = x + step/2;
                        const py = y + step/2;
                        if (!Acoustics.isPointInPolygon(px, py, z.vertices)) continue;
                        let spls = zoneSpeakers.map(s => {
                            if (!Acoustics.hasLineOfSight(s.x, s.y, px, py, z.vertices)) return -Infinity;
                            const m = library.find(l => l.Model === s.model);
                            return Acoustics.getContribution(s, m, px, py, speakerZones.get(s)?.height, z.earLevel, project.frequency);
                        });
                        const t = Acoustics.sumSPL(spls);
                        const val = disp === 'snr' ? t - project.ambientNoise : t;
                        if (val > (hMin - 5)) {
                            ctx.fillStyle = getEASEColor(val, hMin, hMax);
                            const sx = w2s(x, y).x;
                            const sy = w2s(x, y).y;
                            ctx.fillRect(sx, sy, step*scale + 0.5, step*scale + 0.5);
                        }
                    }
                }
            }

            if (z.vertices && z.vertices.length > 0) {
                ctx.beginPath();
                const startPos = w2s(z.vertices[0].x, z.vertices[0].y);
                ctx.moveTo(startPos.x, startPos.y);
                for (let i = 1; i < z.vertices.length; i++) {
                    const vp = w2s(z.vertices[i].x, z.vertices[i].y);
                    ctx.lineTo(vp.x, vp.y);
                }
                ctx.closePath();
                
                ctx.setLineDash([]); 
                ctx.strokeStyle = isPrinting ? colors.wallPrint : (z.id === actZone ? colors.wallActive : colors.wall); 
                ctx.lineWidth = (z.id === actZone && !isPrinting) ? 3 : 1; 
                ctx.stroke();
            }
            
            // Draw Vertex Handles
            if (z.id === actZone && !isPrinting) {
                z.vertices.forEach((v, i) => {
                    const vp = w2s(v.x, v.y);
                    const isSel = selVertex && selVertex.zId === z.id && selVertex.vIdx === i;
                    ctx.beginPath();
                    ctx.arc(vp.x, vp.y, isSel ? 8 : 6, 0, Math.PI * 2);
                    ctx.fillStyle = isSel ? colors.vertexSelected : colors.vertex;
                    ctx.fill();
                    ctx.strokeStyle = colors.vertexOutline;
                    ctx.lineWidth = 1.5;
                    ctx.stroke();
                });
            }

            // Draw rulers for ALL zones (Adaptive)
            const tickColor = isPrinting ? colors.rulerPrint : (z.id === actZone ? colors.rulerActive : colors.ruler); 
            ctx.strokeStyle = tickColor; ctx.fillStyle = tickColor; ctx.font = `bold 10px ${fontFamily}`;
            const labelStep = [0.5, 1, 2, 5, 10, 20, 50, 100].find(s => s * scale >= 100) || 100;
            ctx.textAlign = 'center';
            for(let val = 0; val <= bb.maxX - bb.minX + 0.001; val = Math.round((val + labelStep) * 10) / 10) {
                ctx.beginPath(); ctx.moveTo(pos.x + val*scale, pos.y); ctx.lineTo(pos.x + val*scale, pos.y - 12); ctx.stroke();
                ctx.fillText(Math.round(val * 100) + 'cm', pos.x + val*scale, pos.y - 16);
            }
            ctx.textAlign = 'right';
            for(let val = 0; val <= bb.maxY - bb.minY + 0.001; val = Math.round((val + labelStep) * 10) / 10) {
                ctx.beginPath(); ctx.moveTo(pos.x, pos.y + val*scale); ctx.lineTo(pos.x - 12, pos.y + val*scale); ctx.stroke();
                ctx.fillText(Math.round(val * 100) + 'cm', pos.x - 16, pos.y + val*scale + 4);
            }
        });

        // 機種名などの文字。紙では地が白く、ヒートマップの色も濃淡があるので、印刷時は濃い文字を白く縁取る
        const drawLabel = (text, x, y, color, printColor = colors.labelPrint) => {
            if (isPrinting) {
                ctx.strokeStyle = colors.labelHaloPrint; ctx.lineWidth = 3; ctx.lineJoin = 'round';
                ctx.strokeText(text, x, y);
                ctx.lineJoin = 'miter';
            }
            ctx.fillStyle = isPrinting ? printColor : color;
            ctx.fillText(text, x, y);
        };

        project.speakers.forEach(s => {
            const p = w2s(s.x, s.y);
            const m = library.find(l => l.Model === s.model);
            if (!m) return;
            const z = speakerZones.get(s);
            const earHeight = effectiveEarHeight(z?.earLevel);
            const mountHeight = effectiveMountHeight(s.z, z?.height);
            const h_throw = Math.max(0.01, mountHeight - earHeight);
            // 計算側(getContribution)と同じビーム角を使い、円とヒートマップを一致させる
            const cov = Acoustics.getCeilingBeam(m, project.frequency || 'broadband');
            const isEnabled = s.enabled !== false;
            
            const isBox = m.FormFactor === 'box';
            
            // 1. Coverage Circle (Only for ceiling speakers)
            if (!isBox && m.Type !== 'subwoofer' && isEnabled) {
                // 受音面で軸上より 6dB 落ちる半径(自動配置と同じ定義。Acoustics.getCoverageRadius)
                const r = Math.max(14, Acoustics.getCoverageRadius(cov, h_throw) * scale);
                ctx.save();
                if (z.vertices && z.vertices.length > 0) {
                    ctx.beginPath();
                    const startPos = w2s(z.vertices[0].x, z.vertices[0].y);
                    ctx.moveTo(startPos.x, startPos.y);
                    for (let i = 1; i < z.vertices.length; i++) {
                        const vp = w2s(z.vertices[i].x, z.vertices[i].y);
                        ctx.lineTo(vp.x, vp.y);
                    }
                    ctx.closePath();
                    ctx.clip();
                }
                ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI*2); 
                ctx.strokeStyle = colors.coverage; ctx.lineWidth = 2;
                ctx.setLineDash([]); ctx.shadowColor = colors.coverageShadow; ctx.shadowBlur = 4; ctx.stroke(); 
                ctx.restore();
            }

            // 2. Target Handle and Guide Line (Only for selected box speakers)
            if (isBox && s.id === selSpk) {
                const tp = w2s(s.tx, s.ty);
                const { hBeam } = Acoustics.getBoxBeam(m, project.frequency || 'broadband');
                const angleToTarget = Math.atan2(s.ty - s.y, s.tx - s.x);
                const halfBeamRad = (hBeam / 2) * Math.PI / 180;

                // Beam Edges (-6dB lines)
                ctx.strokeStyle = colors.beamEdge; ctx.setLineDash([10, 5]); ctx.lineWidth = 2;
                [angleToTarget - halfBeamRad, angleToTarget + halfBeamRad].forEach(a => {
                    ctx.beginPath(); ctx.moveTo(p.x, p.y);
                    ctx.lineTo(p.x + Math.cos(a) * 2000, p.y + Math.sin(a) * 2000);
                    ctx.stroke();
                });

                // Center Line
                ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(tp.x, tp.y);
                ctx.strokeStyle = colors.target; ctx.setLineDash([5, 5]); ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
                
                // Target Handle
                ctx.beginPath(); ctx.arc(tp.x, tp.y, 8, 0, Math.PI*2);
                ctx.fillStyle = colors.target; ctx.fill();
                ctx.strokeStyle = colors.outline; ctx.lineWidth = 2; ctx.stroke();
            }

            // 3. Speaker Icon
            if (isBox) {
                ctx.save();
                ctx.translate(p.x, p.y);
                ctx.rotate(Math.atan2(s.ty - s.y, s.tx - s.x));
                ctx.beginPath(); ctx.rect(-10, -8, 20, 16);
                ctx.fillStyle = isEnabled ? (s.id === selSpk ? colors.speakerSelected : colors.speaker) : colors.disabled; 
                ctx.fill();
                ctx.strokeStyle = colors.outline; ctx.lineWidth = 2; ctx.stroke();
                ctx.fillStyle = colors.outline; ctx.fillRect(6, -8, 4, 16);
                ctx.restore();
            } else {
                ctx.beginPath(); ctx.arc(p.x, p.y, s.id === selSpk ? 14 : 10, 0, Math.PI*2); 
                ctx.fillStyle = isEnabled ? (s.id === selSpk ? colors.speakerSelected : colors.speaker) : colors.disabled; 
                ctx.fill(); 
                ctx.strokeStyle = colors.outline; ctx.lineWidth = 2; ctx.stroke();
            }

            if (!isEnabled) {
                ctx.beginPath(); ctx.moveTo(p.x-5, p.y-5); ctx.lineTo(p.x+5, p.y+5);
                ctx.moveTo(p.x+5, p.y-5); ctx.lineTo(p.x-5, p.y+5);
                ctx.strokeStyle = colors.disabledCross; ctx.lineWidth = 2; ctx.stroke();
            }
            
            const { power } = getSpeakerPower(s, m);
            const pwrLabel = power + 'W';
            
            ctx.font = `bold 10px ${fontFamily}`;
            const labelPrint = isEnabled ? colors.labelPrint : colors.labelDisabled;
            drawLabel(s.model + ' (' + pwrLabel + ')', p.x, p.y + (isBox ? 32 : 28), isEnabled ? colors.label : colors.labelDisabled, labelPrint);
            
            if (isBox) {
                const dz = mountHeight - earHeight;
                const dx = s.tx - s.x;
                const dy = s.ty - s.y;
                const distXY = Math.sqrt(dx * dx + dy * dy);
                const tilt = Math.atan2(dz, distXY) * 180 / Math.PI;
                
                ctx.font = `10px ${fontFamily}`;
                drawLabel(t('canvas.tilt', { deg: Math.round(tilt) }), p.x, p.y + 44, isEnabled ? colors.tilt : colors.labelDisabled, labelPrint);
            }
            ctx.shadowBlur = 0;
        });

        // Listener Probes (Triangle Marker)
        project.probes.forEach(pb => {
            const p = w2s(pb.x, pb.y);
            ctx.beginPath();
            ctx.moveTo(p.x, p.y - 12); // Top
            ctx.lineTo(p.x + 10, p.y + 8); // Bottom Right
            ctx.lineTo(p.x - 10, p.y + 8); // Bottom Left
            ctx.closePath();
            
            ctx.fillStyle = colors.probe; ctx.fill();
            ctx.strokeStyle = colors.outline; ctx.lineWidth = 2; ctx.stroke();
            
            // Dot at exact center
            ctx.beginPath(); ctx.arc(p.x, p.y, 2, 0, Math.PI*2); ctx.fillStyle = colors.outline; ctx.fill();
            
            ctx.font = `bold 11px ${fontFamily}`; ctx.textAlign = 'left';
            drawLabel(pb.name, p.x + 14, p.y + 4, colors.probe);
        });

        if (drag && drag.type === 'cal') {
            ctx.beginPath(); ctx.moveTo(drag.sx, drag.sy); ctx.lineTo(mPos.x, mPos.y); 
            ctx.strokeStyle = colors.calibrate; ctx.lineWidth = 3; ctx.setLineDash([10,5]); ctx.stroke(); ctx.setLineDash([]);
            const d = Math.sqrt(Math.pow(mPos.x - drag.sx, 2) + Math.pow(mPos.y - drag.sy, 2));
            ctx.fillStyle = colors.calibrate; ctx.font = `12px ${fontFamily}`; ctx.fillText(Math.round(d) + 'px', mPos.x + 10, mPos.y + 10);
        }
    }, [project.speakers, project.zones, heatStep, project.heatmapRange, project.snrRange, project.frequency, project.ambientNoise, project.showHeatmap, library, img, view, size, drag, mPos, actZone, selSpk, disp, scale, isPrinting, t]);

    const md = (e) => {
        // マウスを押してから離すまでを 1 つのジェスチャーとして履歴に伝える(ドラッグ全体が元に戻す 1 回分になる)
        if (onEditEnd) onEditEnd();
        if (onEditStart) onEditStart();
        dragStartEpoch.current = dragEpochRef.current;
        const r = canvasRef.current.getBoundingClientRect();
        const sx = e.clientX - r.left; const sy = e.clientY - r.top;
        if (interactionMode === 'calibrate') { setDrag({ type: 'cal', sx, sy }); return; }
        const wx = (sx - view.x) / scale; const wy = (sy - view.y) / scale;
        
        // 1. Check for Target Handle (Selected Speaker only)
        if (selSpk) {
            const s = project.speakers.find(x => x.id === selSpk);
            const m = s ? library.find(l => l.Model === s.model) : null;
            if (s && m && m.FormFactor === 'box') {
                if (Math.abs(wx - s.tx) < 20/scale && Math.abs(wy - s.ty) < 20/scale) {
                    setDrag({ type: 'target', id: s.id, wx, wy, ox: s.tx, oy: s.ty, sx, sy });
                    return;
                }
            }
        }

        // 2. Check for Probe Drag
        if (Math.abs(wx - project.probes[0].x) < 40/scale && Math.abs(wy - project.probes[0].y) < 40/scale) {
            setDrag({ type: 'probe', wx, wy, ox: project.probes[0].x, oy: project.probes[0].y, sx, sy });
            return;
        }

        // 3. Check for Speaker Drag
        const spk = project.speakers.find(s => Math.sqrt(Math.pow(s.x-wx,2) + Math.pow(s.y-wy,2)) < 40/scale);
        if (spk) { 
            setSelSpk(spk.id); 
            setDrag({ type: 'spk', id: spk.id, wx, wy, ox: spk.x, oy: spk.y, sx, sy }); 
            return; 
        }
        setSelSpk(null);

        // Check for Vertex Drag
        for (const z of project.zones) {
            for (let i = 0; i < z.vertices.length; i++) {
                const v = z.vertices[i];
                if (Math.abs(wx - v.x) < 20/scale && Math.abs(wy - v.y) < 20/scale) {
                    setSelVertex({ zId: z.id, vIdx: i });
                    setDrag({ type: 'vertex', zId: z.id, vIdx: i, wx, wy, ox: v.x, oy: v.y, sx, sy });
                    return;
                }
            }
        }

        // Edge Hit Detection for Vertex Addition
        for (const z of project.zones) {
            if (z.id !== actZone) continue;
            for (let i = 0, j = z.vertices.length - 1; i < z.vertices.length; j = i++) {
                const v1 = z.vertices[j], v2 = z.vertices[i];
                const l2 = Math.pow(v1.x - v2.x, 2) + Math.pow(v1.y - v2.y, 2);
                if (l2 === 0) continue;
                let t = ((wx - v1.x) * (v2.x - v1.x) + (wy - v1.y) * (v2.y - v1.y)) / l2;
                t = Math.max(0, Math.min(1, t));
                const projX = v1.x + t * (v2.x - v1.x);
                const projY = v1.y + t * (v2.y - v1.y);
                const dist = Math.sqrt(Math.pow(wx - projX, 2) + Math.pow(wy - projY, 2));
                if (dist < 10/scale) {
                    const nx = Math.round(projX / project.gridSize) * project.gridSize;
                    const ny = Math.round(projY / project.gridSize) * project.gridSize;
                    // 頂点配列を直接書き換えない(元に戻す履歴のスナップショットと配列を共有しているため)
                    const newZones = project.zones.map(zz => zz.id === z.id
                        ? { ...zz, vertices: [...zz.vertices.slice(0, i), { x: nx, y: ny }, ...zz.vertices.slice(i)] }
                        : zz);
                    updProj({ zones: newZones });
                    setSelVertex({ zId: z.id, vIdx: i });
                    setDrag({ type: 'vertex', zId: z.id, vIdx: i, wx, wy, ox: nx, oy: ny, sx, sy });
                    return;
                }
            }
        }
        setSelVertex(null);

        const mZone = project.zones.find(z => Acoustics.isPointInPolygon(wx, wy, z.vertices));
        if (mZone) { setActZone(mZone.id); setDrag({ type: 'move', id: mZone.id, wx, wy, sx, sy, initialVertices: JSON.parse(JSON.stringify(mZone.vertices)) }); return; }
        setDrag({ type: 'pan', x: e.clientX, y: e.clientY, ox: view.x, oy: view.y, sx, sy });
    };

    const mm = (e) => {
        const r = canvasRef.current.getBoundingClientRect();
        const sx = e.clientX - r.left; const sy = e.clientY - r.top;
        setMPos({ x: sx, y: sy });
        const wx = (sx - view.x) / scale; const wy = (sy - view.y) / scale;
        if (!drag && interactionMode === 'select') {
            const isOverProbe = Math.abs(wx - project.probes[0].x) < 40/scale && Math.abs(wy - project.probes[0].y) < 40/scale;
            const isOverSpk = project.speakers.some(s => Math.sqrt(Math.pow(s.x-wx,2) + Math.pow(s.y-wy,2)) < 40/scale);
            const isOverVertex = project.zones.some(z => z.vertices.some(v => Math.abs(wx - v.x) < 20/scale && Math.abs(wy - v.y) < 20/scale));
            const isOverZone = project.zones.some(z => Acoustics.isPointInPolygon(wx, wy, z.vertices));
            
            if (isOverProbe || isOverSpk) setHover('pointer');
            else if (isOverVertex) setHover('nwse-resize');
            else if (isOverZone) setHover('grab');
            else setHover(null);
        }
        if (!drag) return;
        // ドラッグ中に元に戻す/やり直すが行われた: 続けると、復元後の別の頂点などを動かしてしまう
        if (isStaleDrag()) { setDrag(null); return; }
        // ボタンが押されていないのにドラッグ状態が残っている場合(ウィンドウの外で離した等)は、ドラッグを終了する
        if (e.buttons === 0) { setDrag(null); if (onEditEnd) onEditEnd(); return; }
        const dx = wx - drag.wx; const dy = wy - drag.wy;
        if (drag.type === 'pan') setView({ x: drag.ox + (e.clientX - drag.x), y: drag.oy + (e.clientY - drag.y) });
        // 先頭の測定点だけを動かす(他の測定点を消さない)
        if (drag.type === 'probe') updProj({ probes: project.probes.map((p, i) => i === 0 ? { ...p, x: drag.ox + dx, y: drag.oy + dy } : p) });
        if (drag.type === 'spk') updProj({ speakers: project.speakers.map(s => s.id === drag.id ? { ...s, x: drag.ox + dx, y: drag.oy + dy } : s) });
        if (drag.type === 'target') updProj({ speakers: project.speakers.map(s => s.id === drag.id ? { ...s, tx: drag.ox + dx, ty: drag.oy + dy } : s) });
        if (drag.type === 'vertex') {
            const nx = Math.round((drag.ox + dx) / project.gridSize) * project.gridSize;
            const ny = Math.round((drag.oy + dy) / project.gridSize) * project.gridSize;
            // 頂点配列を直接書き換えない(履歴のスナップショットと共有しているため)
            updProj({ zones: project.zones.map(z => z.id === drag.zId
                ? { ...z, vertices: z.vertices.map((v, k) => k === drag.vIdx ? { x: nx, y: ny } : v) }
                : z) });
        }
        if (drag.type === 'move') {
            updProj({ zones: project.zones.map(z => z.id === drag.id
                ? { ...z, vertices: drag.initialVertices.map(v => ({ x: v.x + dx, y: v.y + dy })) }
                : z) });
        }
    };

    const mu = (e) => {
        if (drag && !isStaleDrag()) {
            const r = canvasRef.current.getBoundingClientRect();
            const sx = e.clientX - r.left; const sy = e.clientY - r.top;
            const dist = Math.hypot(sx - drag.sx, sy - drag.sy);
            
            // If it's a click (not much movement) on the probe
            if (drag.type === 'probe' && dist < 5) {
                if (onProbeClick) onProbeClick();
            }

            if (drag.type === 'cal') {
                const d = Math.sqrt(Math.pow(mPos.x - drag.sx, 2) + Math.pow(mPos.y - drag.sy, 2));
                if (d > 10) { 
                    const cm = parseFloat(prompt(t('canvas.askDistance'), '100')); 
                    if(cm > 0) {
                        const newPPM = (d / project.zoom) / (cm / 100);
                        updProj({ pixelsPerMeter: newPPM }); 
                        alert(t('canvas.scaleUpdated', { n: newPPM.toFixed(2) }));
                    }
                }
            }
        }
        setDrag(null);
        if (onEditEnd) onEditEnd();
    };

    const onDrop = (e) => {
        e.preventDefault();
        const model = e.dataTransfer.getData('model');
        // ライブラリからのドラッグ以外(外部ファイルのドロップなど)ではスピーカーを追加しない
        if (!model) return;
        const r = canvasRef.current.getBoundingClientRect();
        const wx = (e.clientX - r.left - view.x) / scale;
        const wy = (e.clientY - r.top - view.y) / scale;
        addSpk(wx, wy, model);
    };

    return h('canvas', { 
        ref: canvasRef, onMouseDown: md, onMouseMove: mm, onMouseUp: mu, 
        onDragOver: (e) => e.preventDefault(),
        onDrop: onDrop,
        style: { width: '100%', height: '100%', cursor: (drag && drag.type === 'cal') || interactionMode === 'calibrate' ? 'crosshair' : (drag ? 'grabbing' : (hover || 'crosshair')) } 
    });
};

export default Canvas;
