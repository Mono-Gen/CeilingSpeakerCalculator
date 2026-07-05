import React, { useState, useEffect, useRef } from 'react';
import Icon from '../assets/icons.jsx';
import Acoustics from '../acoustics.js';

const h = React.createElement;

export const Canvas = ({ project, updProj, updZone, interactionMode, addSpk, actZone, setActZone, selSpk, setSelSpk, selVertex, setSelVertex, disp, library, isPrinting, centerToken, onProbeClick }) => {
    const canvasRef = useRef(null);
    const [view, setView] = useState({ x: 100, y: 100 });
    const [drag, setDrag] = useState(null);
    const [img, setImg] = useState(null);
    const [mPos, setMPos] = useState({ x: 0, y: 0 });
    const [hover, setHover] = useState(null);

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

    const w2s = (wx, wy) => ({ x: view.x + wx * scale, y: view.y + wy * scale });
    const s2w = (sx, sy) => ({ x: (sx - view.x) / scale, y: (sy - view.y) / scale });

    useEffect(() => { 
        if (!project.blueprintUrl) { setImg(null); return; }
        const i = new Image(); i.src = project.blueprintUrl; i.onload = () => setImg(i); 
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

    const getEASEColor = (val, min, max) => {
        const r = Math.max(0, Math.min(1, (val - min) / (max - min)));
        const hue = 240 - r * 240;
        return 'hsla(' + hue + ', 100%, 50%, 0.45)';
    };

    useEffect(() => {
        const c = canvasRef.current; if (!c) return;
        const ctx = c.getContext('2d');
        c.width = c.parentElement.clientWidth; c.height = c.parentElement.clientHeight;
        ctx.clearRect(0, 0, c.width, c.height);
        if (img) ctx.drawImage(img, view.x, view.y, img.width * project.zoom, img.height * project.zoom);

        // Performance Optimization: skip heavy heatmap calculation during drag
        const isHeavyDrag = drag && ['spk', 'move', 'resize', 'cal', 'vertex'].includes(drag.type);

        project.zones.forEach(z => {
            const bb = Acoustics.getBoundingBox(z.vertices);
            const pos = w2s(bb.minX, bb.minY);
            const zw = (bb.maxX - bb.minX) * scale;
            const zd = (bb.maxY - bb.minY) * scale;
            
            // Heatmap (Conditional)
            if (project.showHeatmap && !isHeavyDrag) {
                const step = Math.max(0.05, project.gridSize);
                const hMin = disp === 'snr' ? (project.snrRange?.min ?? 5)  : (project.heatmapRange?.min ?? 60);
                const hMax = disp === 'snr' ? (project.snrRange?.max ?? 40) : (project.heatmapRange?.max ?? 100);
                const zoneSpeakers = project.speakers.filter(s => 
                    s.enabled !== false && Acoustics.isPointInPolygon(s.x, s.y, z.vertices)
                );
                for (let x = bb.minX; x <= bb.maxX; x += project.gridSize) {
                    for (let y = bb.minY; y <= bb.maxY; y += project.gridSize) {
                        const px = x + step/2;
                        const py = y + step/2;
                        if (!Acoustics.isPointInPolygon(px, py, z.vertices)) continue;
                        let spls = zoneSpeakers.map(s => {
                            if (!Acoustics.hasLineOfSight(s.x, s.y, px, py, z.vertices)) return -Infinity;
                            const m = library.find(l => l.Model === s.model);
                            const zHeight = parseFloat(z.height);
                            const zEar = parseFloat(z.earLevel);
                            const safeHeight = isNaN(zHeight) ? 3.0 : zHeight;
                            const safeEar = isNaN(zEar) ? 1.2 : zEar;
                            return Acoustics.getContribution(s, m, px, py, safeHeight, safeEar, project.frequency);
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
                ctx.strokeStyle = isPrinting ? '#94a3b8' : (z.id === actZone ? '#38bdf8' : 'rgba(148,163,184,0.3)'); 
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
                    ctx.fillStyle = isSel ? '#facc15' : '#38bdf8';
                    ctx.fill();
                    ctx.strokeStyle = '#fff';
                    ctx.lineWidth = 1.5;
                    ctx.stroke();
                });
            }

            // Draw rulers for ALL zones (Adaptive)
            const tickColor = isPrinting ? '#94a3b8' : (z.id === actZone ? '#38bdf8' : 'rgba(148,163,184,0.6)'); 
            ctx.strokeStyle = tickColor; ctx.fillStyle = tickColor; ctx.font = 'bold 10px Inter';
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

        project.speakers.forEach(s => {
            const p = w2s(s.x, s.y);
            const m = library.find(l => l.Model === s.model);
            if (!m) return;
            const z = project.zones.find(zone => Acoustics.isPointInPolygon(s.x, s.y, zone.vertices)) || project.zones[0];
            const zHeight = parseFloat(z?.height);
            const zEar = parseFloat(z?.earLevel);
            const safeHeight = isNaN(zHeight) ? 3.0 : zHeight;
            const safeEar = isNaN(zEar) ? 1.2 : zEar;
            const h_throw = Math.max(0.01, safeHeight - safeEar);
            const cov = (m.Profiles && m.Profiles[project.frequency || 'broadband']) || 110;
            const isEnabled = s.enabled !== false;
            
            const isBox = m.FormFactor === 'box';
            
            // 1. Coverage Circle (Only for ceiling speakers)
            if (!isBox && m.Type !== 'subwoofer' && isEnabled) {
                // 数値反復法により、(距離減衰) + (指向性減衰) = 6dB となる床面カバレッジ境界角を算出
                // Math.PI / 2.1 (約85.7度) でクランプし、tan(90度) = 無限大 による計算破綻を防ぐ
                const halfCovRad = Math.max(0.01, (cov / 2) * Math.PI / 180);
                let lo = 0, hi = Math.PI / 2.1;
                for (let i = 0; i < 20; i++) {
                    const mid = (lo + hi) / 2;
                    const distLoss = 20 * Math.log10(1 / Math.cos(mid));
                    const dirLoss = 6.0 * Math.pow(mid / halfCovRad, 2);
                    if (distLoss + dirLoss < 6) lo = mid; else hi = mid;
                }
                const k_rad = (lo + hi) / 2;
                const r = Math.max(14, h_throw * Math.tan(Math.max(0, k_rad)) * scale);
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
                ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2;
                ctx.setLineDash([]); ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 4; ctx.stroke(); 
                ctx.restore();
            }

            // 2. Target Handle and Guide Line (Only for selected box speakers)
            if (isBox && s.id === selSpk) {
                const tp = w2s(s.tx, s.ty);
                const hBeam = m.H_Beam || (m.Profiles && m.Profiles[project.frequency || 'broadband']) || 110;
                const angleToTarget = Math.atan2(s.ty - s.y, s.tx - s.x);
                const halfBeamRad = (hBeam / 2) * Math.PI / 180;

                // Beam Edges (-6dB lines)
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)'; ctx.setLineDash([10, 5]); ctx.lineWidth = 2;
                [angleToTarget - halfBeamRad, angleToTarget + halfBeamRad].forEach(a => {
                    ctx.beginPath(); ctx.moveTo(p.x, p.y);
                    ctx.lineTo(p.x + Math.cos(a) * 2000, p.y + Math.sin(a) * 2000);
                    ctx.stroke();
                });

                // Center Line
                ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(tp.x, tp.y);
                ctx.strokeStyle = '#facc15'; ctx.setLineDash([5, 5]); ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
                
                // Target Handle
                ctx.beginPath(); ctx.arc(tp.x, tp.y, 8, 0, Math.PI*2);
                ctx.fillStyle = '#facc15'; ctx.fill();
                ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 2; ctx.stroke();
            }

            // 3. Speaker Icon
            if (isBox) {
                ctx.save();
                ctx.translate(p.x, p.y);
                ctx.rotate(Math.atan2(s.ty - s.y, s.tx - s.x));
                ctx.beginPath(); ctx.rect(-10, -8, 20, 16);
                ctx.fillStyle = isEnabled ? (s.id === selSpk ? '#fff' : '#38bdf8') : '#64748b'; 
                ctx.fill();
                ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 2; ctx.stroke();
                ctx.fillStyle = '#0f172a'; ctx.fillRect(6, -8, 4, 16);
                ctx.restore();
            } else {
                ctx.beginPath(); ctx.arc(p.x, p.y, s.id === selSpk ? 14 : 10, 0, Math.PI*2); 
                ctx.fillStyle = isEnabled ? (s.id === selSpk ? '#fff' : '#38bdf8') : '#64748b'; 
                ctx.fill(); 
                ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 2; ctx.stroke();
            }

            if (!isEnabled) {
                ctx.beginPath(); ctx.moveTo(p.x-5, p.y-5); ctx.lineTo(p.x+5, p.y+5);
                ctx.moveTo(p.x+5, p.y-5); ctx.lineTo(p.x-5, p.y+5);
                ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
            }
            
            const isLz = !m.Taps || s.mode === 'low-z';
            const pwrLabel = isLz ? m.ProgramPower + 'W' : s.tap + 'W';
            
            ctx.font = 'bold 10px Inter';
            ctx.fillStyle = isEnabled ? '#fff' : '#64748b';
            ctx.fillText(s.model + ' (' + pwrLabel + ')', p.x, p.y + (isBox ? 32 : 28));
            
            if (isBox) {
                const sz = parseFloat(s.z ?? z.height) || 0;
                const ze = parseFloat(z.earLevel) || 0;
                const dz = sz - ze;
                const dx = s.tx - s.x;
                const dy = s.ty - s.y;
                const distXY = Math.sqrt(dx * dx + dy * dy);
                const tilt = Math.atan2(dz, distXY) * 180 / Math.PI;
                
                ctx.font = '10px Inter';
                ctx.fillStyle = isEnabled ? '#fbbf24' : '#64748b'; 
                ctx.fillText('Tilt: ' + Math.round(tilt) + '°', p.x, p.y + 44);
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
            
            ctx.fillStyle = '#facc15'; ctx.fill();
            ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 2; ctx.stroke();
            
            // Dot at exact center
            ctx.beginPath(); ctx.arc(p.x, p.y, 2, 0, Math.PI*2); ctx.fillStyle = '#0f172a'; ctx.fill();
            
            ctx.fillStyle = '#facc15'; ctx.font = 'bold 11px Inter'; ctx.textAlign = 'left';
            ctx.fillText(pb.name, p.x + 14, p.y + 4);
        });

        if (drag && drag.type === 'cal') {
            ctx.beginPath(); ctx.moveTo(drag.sx, drag.sy); ctx.lineTo(mPos.x, mPos.y); 
            ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3; ctx.setLineDash([10,5]); ctx.stroke(); ctx.setLineDash([]);
            const d = Math.sqrt(Math.pow(mPos.x - drag.sx, 2) + Math.pow(mPos.y - drag.sy, 2));
            ctx.fillStyle = '#facc15'; ctx.font = '12px Inter'; ctx.fillText(Math.round(d) + 'px', mPos.x + 10, mPos.y + 10);
        }
    }, [project.speakers, project.zones, project.gridSize, project.heatmapRange, project.frequency, project.ambientNoise, project.showHeatmap, library, img, view, drag, mPos, actZone, selSpk, disp, scale, isPrinting]);

    const md = (e) => {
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
                    const newZones = [...project.zones];
                    const nz = newZones.find(x => x.id === z.id);
                    const nx = Math.round(projX / project.gridSize) * project.gridSize;
                    const ny = Math.round(projY / project.gridSize) * project.gridSize;
                    nz.vertices.splice(i, 0, { x: nx, y: ny });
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
        const dx = wx - drag.wx; const dy = wy - drag.wy;
        if (drag.type === 'pan') setView({ x: drag.ox + (e.clientX - drag.x), y: drag.oy + (e.clientY - drag.y) });
        if (drag.type === 'probe') updProj({ probes: [{ ...project.probes[0], x: drag.ox + dx, y: drag.oy + dy }] });
        if (drag.type === 'spk') updProj({ speakers: project.speakers.map(s => s.id === drag.id ? { ...s, x: drag.ox + dx, y: drag.oy + dy } : s) });
        if (drag.type === 'target') updProj({ speakers: project.speakers.map(s => s.id === drag.id ? { ...s, tx: drag.ox + dx, ty: drag.oy + dy } : s) });
        if (drag.type === 'vertex') {
            const newZones = [...project.zones];
            const z = newZones.find(z => z.id === drag.zId);
            const nx = Math.round((drag.ox + dx) / project.gridSize) * project.gridSize;
            const ny = Math.round((drag.oy + dy) / project.gridSize) * project.gridSize;
            z.vertices[drag.vIdx] = { x: nx, y: ny };
            updProj({ zones: newZones });
        }
        if (drag.type === 'move') {
            const newZones = [...project.zones];
            const z = newZones.find(z => z.id === drag.id);
            z.vertices = drag.initialVertices.map(v => ({ x: v.x + dx, y: v.y + dy }));
            updProj({ zones: newZones });
        }
    };

    const mu = (e) => {
        if (drag) {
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
                    const cm = parseFloat(prompt('Enter the actual distance of this line (cm):', '100')); 
                    if(cm > 0) {
                        const newPPM = (d / project.zoom) / (cm / 100);
                        updProj({ pixelsPerMeter: newPPM }); 
                        alert('Scale updated: ' + newPPM.toFixed(2) + ' px/m');
                    }
                }
            }
        }
        setDrag(null);
    };

    const onDrop = (e) => {
        e.preventDefault();
        const model = e.dataTransfer.getData('model');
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
