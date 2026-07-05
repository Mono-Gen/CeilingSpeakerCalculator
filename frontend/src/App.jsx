import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Acoustics } from './acoustics.js';
import { Icon } from './assets/icons.jsx';
import RoomPanel from './components/RoomPanel.jsx';
import LibraryPanel from './components/LibraryPanel.jsx';
import Canvas from './components/Canvas.jsx';
import * as Backend from '../wailsjs/go/main/App.js';
import { parseSpeakersCSV } from './utils/csvParser.js';

const h = React.createElement;

// Custom Markdown renderer supporting Headings, Lists, Inline formats and GitHub-style Alerts
const renderMarkdown = (mdText) => {
    if (!mdText) return '';
    
    // 1. Basic HTML escaping
    let text = mdText
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    // 2. Process Blockquotes & GitHub Alerts
    const lines = text.split('\n');
    let inAlert = false;
    let alertType = 'note';
    let alertContent = [];
    let processedLines = [];

    const flushAlert = () => {
        if (inAlert) {
            processedLines.push(`<div class="alert-box alert-${alertType}">${alertContent.join('<br/>')}</div>`);
            inAlert = false;
            alertContent = [];
        }
    };

    lines.forEach(line => {
        const trimmed = line.trim();
        if (trimmed.startsWith('&gt;')) {
            let content = trimmed.substring(4).trim();
            if (content.startsWith('[!NOTE]')) {
                flushAlert();
                inAlert = true; alertType = 'note';
                content = content.replace('[!NOTE]', '').trim();
            } else if (content.startsWith('[!TIP]')) {
                flushAlert();
                inAlert = true; alertType = 'tip';
                content = content.replace('[!TIP]', '').trim();
            } else if (content.startsWith('[!IMPORTANT]')) {
                flushAlert();
                inAlert = true; alertType = 'important';
                content = content.replace('[!IMPORTANT]', '').trim();
            } else if (content.startsWith('[!WARNING]')) {
                flushAlert();
                inAlert = true; alertType = 'warning';
                content = content.replace('[!WARNING]', '').trim();
            } else if (!inAlert) {
                // Fallback to normal blockquote
                inAlert = true; alertType = 'blockquote';
            }
            if (content) alertContent.push(content);
        } else {
            flushAlert();
            processedLines.push(line);
        }
    });
    flushAlert();

    text = processedLines.join('\n');

    // 3. Headings
    text = text
        .replace(/^# (.*$)/gim, '<h1>$1</h1>')
        .replace(/^## (.*$)/gim, '<h2>$1</h2>')
        .replace(/^### (.*$)/gim, '<h3>$1</h3>');

    // 4. Unordered Lists (Parse line-by-line before newline conversions)
    const textLines = text.split('\n');
    let inList = false;
    const finalLines = [];
    textLines.forEach(line => {
        const listMatch = line.match(/^[\*\-]\s+(.*)$/);
        if (listMatch) {
            if (!inList) {
                finalLines.push('<ul>');
                inList = true;
            }
            finalLines.push(`<li>${listMatch[1]}</li>`);
        } else {
            if (inList) {
                finalLines.push('</ul>');
                inList = false;
            }
            finalLines.push(line);
        }
    });
    if (inList) finalLines.push('</ul>');
    text = finalLines.join('\n');

    // 5. Inline Formatting (Strong, Em, Code)
    text = text
        .replace(/\*\*(.*?)\*\*/gim, '<strong>$1</strong>')
        .replace(/\*(.*?)\*/gim, '<em>$1</em>')
        .replace(/`([^`]+)`/gim, '<code>$1</code>');

    // 6. Line breaks and cleanup
    text = text.replace(/\n/g, '<br/>');
    text = text
        .replace(/<\/ul><br\/>/g, '</ul>')
        .replace(/<ul><br\/>/g, '<ul>')
        .replace(/<\/li><br\/>/g, '</li>')
        .replace(/<\/h1><br\/>/g, '</h1>')
        .replace(/<\/h2><br\/>/g, '</h2>')
        .replace(/<\/h3><br\/>/g, '</h3>')
        .replace(/<\/div><br\/>/g, '</div>');

    return text;
};



// Safe UUID Generator with fallback for non-secure context
const generateUUID = () => {
    if (typeof window !== 'undefined' && window.crypto && window.crypto.randomUUID) {
        return window.crypto.randomUUID();
    }
    return Math.random().toString(36).substring(2, 15) + '-' + Date.now().toString(36);
};

export const App = () => {
    // Current opened project file path on desktop
    const [currentPath, setCurrentPath] = useState('');
    const [recentFiles, setRecentFiles] = useState([]);
    
    // Display URL for canvas (always base64/dataurl resolved)
    const [blueprintDisplayUrl, setBlueprintDisplayUrl] = useState(null);

    // Toast Notification System state
    const [toasts, setToasts] = useState([]);

    const showToast = useCallback((message, type = 'info') => {
        const id = generateUUID();
        setToasts(t => [...t, { id, message, type }]);
        setTimeout(() => {
            setToasts(t => t.filter(x => x.id !== id));
        }, 3000);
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
    const [showProbePopup, setShowProbePopup] = useState(false);

    // Initial Load
    useEffect(() => {
        // Load library from Go
        Backend.GetLibrary().then(lib => {
            setProject(p => ({ ...p, library: lib || [] }));
            if (lib && lib.length > 0) setSelModel(lib[0].Model);
        }).catch(err => {
            console.error("Failed to load speaker library:", err);
            showToast("Failed to load speaker library: " + (err.message || err), "error");
        });

        // Load recent files history
        Backend.GetRecentFiles().then(files => {
            setRecentFiles(files || []);
        }).catch(err => {
            console.error("Failed to load recent files:", err);
            showToast("Failed to load recent files history: " + (err.message || err), "error");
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

        const isAbs = url.includes(':') || url.startsWith('/') || url.startsWith('\\');

        if (isAbs) {
            // Absolute path, load directly
            Backend.LoadBlueprint("", url).then(base64Data => {
                setBlueprintDisplayUrl(base64Data);
            }).catch(err => {
                console.error("Failed to load absolute blueprint file:", err);
                showToast("Failed to load blueprint image: " + (err.message || err), "error");
                // 読み込みエラー時は以前表示されていた表示URLを維持する（即時nullにして画面を真っ白にしない）
            });
        } else if (currentPath) {
            // Relative path, load relative to project path
            Backend.LoadBlueprint(currentPath, url).then(base64Data => {
                setBlueprintDisplayUrl(base64Data);
            }).catch(err => {
                console.error("Failed to load relative blueprint file:", err);
                showToast("Failed to load relative blueprint image: " + (err.message || err), "error");
                // 同様に、非同期タイミングや一時的なエラーで消失するのを防ぐため、以前の表示を維持する
            });
        }
    }, [project.blueprintUrl, currentPath]);

    const refreshRecentFiles = () => {
        Backend.GetRecentFiles().then(files => {
            setRecentFiles(files || []);
        }).catch(err => {
            console.error("Failed to refresh recent files:", err);
            showToast("Failed to update recent files list: " + (err.message || err), "error");
        });
    };

    const updProj = useCallback((u) => setProject(p => ({ ...p, ...u, _ts: Date.now() })), []);
    const updZone = useCallback((id, u) => setProject(p => ({ ...p, zones: p.zones.map(z => z.id === id ? { ...z, ...u } : z), _ts: Date.now() })), []);
    
    const projectRef = useRef(project);
    useEffect(() => { projectRef.current = project; }, [project]);

    // Keybinds (Delete, Save)
    useEffect(() => {
        const handleKeys = (e) => {
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
            
            const proj = projectRef.current;
            // Delete / Backspace key
            if (e.key === 'Delete' || e.key === 'Backspace') {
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
        setProject(p => ({ ...p, zones: newZones, speakers: newSpeakers }));
        setActZone(newZones[0].id);
    };

    const addSpk = (x, y, model) => {
        const m = project.library.find(l => l.Model === (model || selModel));
        if (!m) return;
        const id = 's-' + generateUUID();
        const hasHz = !!m.Taps;
        const zone = project.zones.find(z => Acoustics.isPointInPolygon(x, y, z.vertices)) || project.zones.find(z => z.id === actZone) || project.zones[0];
        
        const isBox = m.FormFactor === 'box';
        const s = { 
            id, 
            model: (model || selModel), 
            x, y, 
            z: zone.height,
            tx: isBox ? x + 2 : x,
            ty: isBox ? y : y,
            tap: hasHz ? parseFloat(m.Taps.split(',')[0]) : m.ProgramPower, 
            lowZPower: hasHz ? null : m.ProgramPower,
            enabled: true, 
            mode: hasHz ? 'high-z' : 'low-z' 
        };
        setProject(p => ({ ...p, speakers: [...p.speakers, s] }));
        setSelSpk(id);
    };

    const probeValue = useMemo(() => {
        const p = project.probes[0];
        const zone = project.zones.find(z => Acoustics.isPointInPolygon(p.x, p.y, z.vertices)) || project.zones[0];
        const zoneSpeakers = project.speakers.filter(s => 
            s.enabled !== false && Acoustics.isPointInPolygon(s.x, s.y, zone.vertices)
        );
        const placedModels = Array.from(new Set(zoneSpeakers.map(s => s.model)));
        const modelSpecs = placedModels.map(name => project.library.find(l => l.Model === name)).filter(Boolean);
        if (modelSpecs.length === 0) return { spl: 'N/A', snr: 'N/A', fidelity: 'N/A', fidColor: '#94a3b8', rollOff: '0.0', effResponseMax: 0, effRangeMax: 0, sysResMin: 0, sysRanMin: 0 };

        const spls = zoneSpeakers.map(s => {
            if (!Acoustics.hasLineOfSight(s.x, s.y, p.x, p.y, zone.vertices)) return -Infinity;
            return Acoustics.getContribution(s, project.library.find(l => l.Model === s.model), p.x, p.y, zone.height, zone.earLevel, 'broadband');
        });
        const total = Acoustics.sumSPL(spls);

        const fullRangeSpeakers = zoneSpeakers.filter(s => {
            const m = project.library.find(l => l.Model === s.model);
            return m && m.Type !== 'subwoofer';
        });

        let fidelity = 'N/A (Sub Only)'; let fidColor = '#94a3b8';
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

            fidelity = 'Full'; fidColor = '#10b981';
            if (rollOff > 3)  { fidelity = 'Good';      fidColor = '#34d399'; }
            if (rollOff > 6)  { fidelity = 'Muffled';   fidColor = '#facc15'; }
            if (rollOff > 10) { fidelity = 'Poor';       fidColor = '#fb923c'; }
            if (rollOff > 15) { fidelity = 'Very Poor';  fidColor = '#f43f5e'; }
        }

        const catalogResMax = Math.max(...modelSpecs.map(m => m.FreqResponse?.max || 16000));
        const catalogRanMax = Math.max(...modelSpecs.map(m => m.FreqRange?.max || 20000));
        const shiftFactor = Math.pow(2, -Math.max(0, rollOff) / 6);
        
        return { 
            spl: isFinite(total) ? total.toFixed(1) : 'N/A', 
            snr: isFinite(total) ? (total - (parseFloat(project.ambientNoise) || 0)).toFixed(1) : 'N/A',
            fidelity, fidColor, rollOff: rollOff.toFixed(1),
            effResponseMax: Math.round(catalogResMax * shiftFactor),
            effRangeMax: Math.round(catalogRanMax * shiftFactor),
            sysResMin: Math.min(...modelSpecs.map(m => m.FreqResponse?.min || 80)),
            sysRanMin: Math.min(...modelSpecs.map(m => m.FreqRange?.min || 60))
        };
    }, [project.speakers, project.probes, project.zones, project.ambientNoise, project.library]);

    // Go Native dialog actions
    const selectBlueprintFile = () => {
        Backend.SelectFile("Select Blueprint Image", "Image Files", "*.png;*.jpg;*.jpeg;*.gif;*.bmp").then(path => {
            if (!path) return;
            // Simply store the absolute path. It will be copied and converted to relative on save.
            updProj({ blueprintUrl: path });
            showToast("Blueprint file selected.", "success");
        }).catch(err => {
            console.error(err);
            showToast("Failed to select blueprint file: " + (err.message || err), "error");
        });
    };

    const validateAndSanitizeProject = (data) => {
        if (!data || typeof data !== 'object') {
            throw new Error("Invalid project format: not an object");
        }
        if (!data.projectName) {
            data.projectName = "Loaded Project";
        }
        if (!Array.isArray(data.zones)) {
            data.zones = [];
        } else {
            data.zones.forEach((z, i) => {
                if (!z.id) z.id = `z-loaded-${i}-${Date.now()}`;
                if (!z.name) z.name = `Zone ${i + 1}`;
                const zh = parseFloat(z.height);
                z.height = isNaN(zh) ? 3.0 : zh;
                const ze = parseFloat(z.earLevel);
                z.earLevel = isNaN(ze) ? 1.2 : ze;
                if (!Array.isArray(z.vertices)) z.vertices = [];
            });
        }
        if (!Array.isArray(data.speakers)) {
            data.speakers = [];
        } else {
            data.speakers.forEach((s, i) => {
                if (!s.id) s.id = `s-loaded-${i}-${Date.now()}`;
                s.x = parseFloat(s.x) || 0;
                s.y = parseFloat(s.y) || 0;
                s.enabled = s.enabled !== false;
            });
        }
        if (!Array.isArray(data.probes)) {
            data.probes = [];
        } else {
            data.probes.forEach((p, i) => {
                if (!p.id) p.id = `p-loaded-${i}-${Date.now()}`;
                p.x = parseFloat(p.x) || 0;
                p.y = parseFloat(p.y) || 0;
            });
        }
        if (!Array.isArray(data.library)) {
            data.library = [];
        }
        const an = parseFloat(data.ambientNoise);
        data.ambientNoise = isNaN(an) ? 40 : an;
        const gs = parseFloat(data.gridSize);
        data.gridSize = (isNaN(gs) || gs <= 0) ? 0.2 : gs;
        data.frequency = data.frequency || 'broadband';
        data.showHeatmap = data.showHeatmap !== false;
        return data;
    };

    // Load project via Go dialog
    const loadProject = (path = '') => {
        Backend.LoadProject(path).then(res => {
            if (!res || !res.data) return;
            try {
                const parsed = JSON.parse(res.data);
                const data = validateAndSanitizeProject(parsed);
                const userLib = data.library || [];
                const localLib = [...project.library];
                const addedSpecs = [];
                userLib.forEach(spk => {
                    if (!localLib.find(m => m.Model === spk.Model)) {
                        localLib.push(spk);
                        addedSpecs.push(spk);
                    }
                });
                
                if (addedSpecs.length > 0) {
                    addedSpecs.forEach(spk => {
                        Backend.SaveSpeaker(spk).catch(err => {
                            console.error("Failed to auto-save loaded speaker:", err);
                            showToast("Failed to save speaker to library: " + (err.message || err), "error");
                        });
                    });
                }

                setProject({ ...data, library: localLib, _ts: Date.now() });
                setCurrentPath(res.path);
                setSelSpk(null); 
                setCenterToken(t => t + 1);
                refreshRecentFiles();
                showToast("Project loaded successfully.", "success");
            } catch (err) {
                showToast('Failed to parse project JSON: ' + err.message, "error");
            }
        }).catch(err => {
            if (err && err.toString().includes("cancel")) return;
            showToast('Error loading project: ' + (err.message || err), "error");
        });
    };

    // Save project helper
    const saveProjectToFile = (path) => {
        const usedModels = Array.from(new Set(project.speakers.map(s => s.model)));
        const savedLibrary = (project.library || []).filter(m => usedModels.includes(m.Model));
        const projectToSave = { ...project, library: savedLibrary };
        const dataStr = JSON.stringify(projectToSave, null, 2);
        Backend.SaveProject(path, dataStr).then(savedPath => {
            if (savedPath) {
                setCurrentPath(savedPath);
                refreshRecentFiles();
                Backend.LoadProject(savedPath).then(res => {
                    if (res?.data) {
                        try {
                            const data = JSON.parse(res.data);
                            if (data.blueprintUrl !== project.blueprintUrl) {
                                updProj({ blueprintUrl: data.blueprintUrl });
                            }
                        } catch (e) {
                            console.error("Failed to parse loaded project for sync:", e);
                        }
                    }
                });
                
                showToast("Project saved successfully!", "success");
            }
        }).catch(err => {
            if (err && err.toString().includes("cancel")) return;
            showToast('Error saving project: ' + (err.message || err), "error");
        });
    };

    const saveProjectDirect = () => {
        saveProjectToFile(currentPath);
    };

    const saveProjectAs = () => {
        saveProjectToFile("");
    };

    const resetProject = () => {
        const name = window.prompt('Enter new project name:', 'New Project');
        if (name === null) return;
        const newZoneId = 'z-' + generateUUID();
        setProject(p => ({
            ...p, projectName: name || 'New Project', blueprintUrl: null, frequency: 'broadband', ambientNoise: 40, gridSize: 0.2, showHeatmap: true,
            speakers: [], zones: [{ id: newZoneId, name: 'Zone 1', x: 0, y: 0, width: 10, depth: 10, height: 2.7, earLevel: 1.2, vertices: [{x:0, y:0}, {x:10, y:0}, {x:10, y:10}, {x:0, y:10}] }],
            probes: [{ id: 'p1', name: 'Measure', x: 5, y: 5 }], _ts: Date.now()
        }));
        setActZone(newZoneId);
        setCurrentPath('');
        setBlueprintDisplayUrl(null);
        setDisp('spl'); 
        setSelSpk(null); 
        setCenterToken(t => t + 1);
    };

    // Go API Speaker library handlers passed to components
    const handleSaveSpeaker = (spk) => {
        Backend.SaveSpeaker(spk).then(() => {
            showToast(`Speaker "${spk.Model}" saved to library.`, "success");
        }).catch(err => {
            console.error("Failed to save speaker file:", err);
            showToast("Failed to save speaker specification: " + (err.message || err), "error");
        });
    };

    const handleDeleteSpeaker = (model) => {
        Backend.DeleteSpeaker(model).then(() => {
            showToast(`Speaker "${model}" deleted from library.`, "success");
        }).catch(err => {
            console.error("Failed to delete speaker file:", err);
            showToast("Failed to delete speaker: " + (err.message || err), "error");
        });
    };

    const handleSelectFolder = () => {
        Backend.SelectSpeakersFolder().then(newPath => {
            if (!newPath) return; // cancelled
            
            // Reload speaker library
            Backend.GetLibrary().then(lib => {
                setProject(p => ({ ...p, library: lib || [] }));
                if (lib && lib.length > 0) setSelModel(lib[0].Model);
                showToast("Speakers folder changed successfully.", "success");
            }).catch(err => {
                console.error("Failed to reload library:", err);
                showToast("Failed to reload library: " + (err.message || err), "error");
            });
        }).catch(err => {
            if (err && err.toString().includes("cancel")) return;
            showToast('Failed to select speakers folder: ' + (err.message || err), "error");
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
                        const confirmLoad = window.confirm(`Do you want to load project "${parsed.projectName}"?`);
                        if (!confirmLoad) return;
                        
                        const data = validateAndSanitizeProject(parsed);
                        const userLib = data.library || [];
                        const mergedLib = [...project.library];
                        const addedSpecs = [];
                        userLib.forEach(spk => {
                            if (!mergedLib.find(m => m.Model === spk.Model)) {
                                mergedLib.push(spk);
                                addedSpecs.push(spk);
                            }
                        });
                        
                        if (addedSpecs.length > 0) {
                            addedSpecs.forEach(spk => {
                                Backend.SaveSpeaker(spk).catch(err => console.error("Failed to auto-save loaded speaker:", err));
                            });
                        }

                        setProject({ ...data, library: mergedLib, _ts: Date.now() });
                        // Wails browser sandbox cannot retrieve full path from dropped HTML5 File,
                        // so we treat it as unsaved (no path) for safety, prompting Save As later.
                        setCurrentPath('');
                        setSelSpk(null);
                        setCenterToken(t => t + 1);
                    } else if (parsed.Model && parsed.Sensitivity) {
                        // It's a speaker model! Import it.
                        const confirmImport = window.confirm(`Do you want to import speaker "${parsed.Model}" to library?`);
                        if (!confirmImport) return;

                        let mergedLib = [...project.library];
                        const idx = mergedLib.findIndex(m => m.Model === parsed.Model);
                        if (idx >= 0) mergedLib[idx] = parsed; else mergedLib.push(parsed);

                        updProj({ library: mergedLib });
                        handleSaveSpeaker(parsed);
                        alert(`Speaker "${parsed.Model}" imported successfully!`);
                    } else {
                        alert("Invalid JSON format. Not a project or speaker specification.");
                    }
                } catch (err) {
                    alert("Failed to parse JSON file: " + err.message);
                }
            };
            reader.readAsText(file);
        } else if (ext === 'csv') {
            // Forward to CSV import
            const confirmCSV = window.confirm(`Do you want to import speaker library from "${file.name}"?`);
            if (!confirmCSV) return;
            
            const reader = new FileReader();
            reader.onload = (ev) => {
                try {
                    const newLib = parseSpeakersCSV(ev.target.result);
                    if (newLib.length) {
                        const merged = [...project.library];
                        newLib.forEach(item => {
                            const idx = merged.findIndex(m => m.Model === item.Model);
                            if (idx >= 0) merged[idx] = item; else merged.push(item);
                            handleSaveSpeaker(item);
                        });
                        updProj({ library: merged });
                        alert(`Successfully imported ${newLib.length} speakers!`);
                    }
                } catch (err) {
                    alert("Failed to parse CSV file: " + err.message);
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

    // Override blueprint Url on Canvas with DisplayUrl
    const canvasProject = { ...project, blueprintUrl: blueprintDisplayUrl };

    return h('div', { 
        className: 'app-container',
        onDragOver: (e) => e.preventDefault(),
        onDrop: handleGlobalDrop
    },
        // Print layout
        h('div', { className: 'print-only' },
            h('h1', { style: { textAlign: 'center', marginBottom: '30px', borderBottom: '2px solid #000', paddingBottom: '10px' } }, project.projectName || 'Design Report'),
            h('div', { style: { display: 'flex', justifyContent: 'flex-start', marginBottom: '30px' } },
                h('div', null, h('b', null, 'Date: '), new Date().toLocaleDateString()),
                currentPath && h('div', { style: { marginLeft: '30px' } }, h('b', null, 'File: '), currentPath.split(/[\\/]/).pop())
            ),
            h('h2', { style: { fontSize: '1.2rem', marginBottom: '10px' } }, 'Equipment Summary'),
            h('table', { style: { width: '100%', borderCollapse: 'collapse', marginBottom: '30px' } },
                h('thead', null, h('tr', null, 
                    ['Model', 'Qty', 'Sensitivity', 'Setting (W)'].map(t => h('th', { style: { border: '1px solid #000', padding: '8px', textAlign: 'left', backgroundColor: '#f5f5f5' } }, t))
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
                    h('td', { style: { border: '1px solid #000', padding: '8px' } }, item.model),
                    h('td', { style: { border: '1px solid #000', padding: '8px' } }, item.qty),
                    h('td', { style: { border: '1px solid #000', padding: '8px' } }, item.sens, ' dB'),
                    h('td', { style: { border: '1px solid #000', padding: '8px' } }, item.tap)
                )))
            ),
            h('div', { style: { marginTop: '30px', marginBottom: '10px' } }, h('b', null, 'Acoustic Heatmap'))
        ),
        
        // Desktop Layout Header
        h('header', { className: 'app-header no-print' },
            h('h1', null, 'CeilingSpeakerCalculator ', h('span', { className: 'version-badge' }, 'v0.9.1 Desktop')),
            h('div', { className: 'header-actions' },
                h('div', { className: 'interaction-toggle' },
                    h('button', { className: interactionMode === 'select' ? 'active' : '', onClick: () => setInteractionMode('select'), title: 'Select/Drag' }, Icon('mouse')),
                    h('button', { className: interactionMode === 'calibrate' ? 'active' : '', onClick: () => setInteractionMode('calibrate'), title: 'Calibrate Scale' }, Icon('ruler')),
                    h('button', { onClick: () => setCenterToken(t => t + 1), title: 'Center View' }, Icon('maximize'))
                ),
                h('div', { className: 'divider' }),
                h('button', { className: 'btn-secondary', onClick: resetProject, title: 'New Project' }, Icon('plus'), ' New'),
                h('button', { className: 'btn-secondary', onClick: saveProjectDirect, title: 'Save (Ctrl+S)' }, Icon('save'), currentPath ? ' Save' : ' Save...'),
                h('button', { className: 'btn-secondary', onClick: saveProjectAs, title: 'Save As...' }, 'Save As...'),
                h('button', { className: 'btn-secondary', onClick: () => loadProject(''), title: 'Load File' }, 'Load'),
                h('button', { className: 'btn-primary', onClick: handlePrint }, 'Report'),
                h('div', { style: { display: 'flex', gap: '4px' } },
                    h('button', { className: 'btn-primary', style: { backgroundColor: '#6366f1' }, onClick: selectBlueprintFile }, 'Blueprint'),
                    project.blueprintUrl && h('button', { className: 'btn-primary', style: { backgroundColor: '#ef4444', padding: '0 12px', minWidth: '40px' }, onClick: () => updProj({ blueprintUrl: null }) }, '×')
                )
            )
        ),
        
        h('main', { className: 'app-main' },
            h('aside', { className: 'app-sidebar no-print' },
                h('div', { className: 'sidebar-tabs' },
                    h('button', { className: tab === 'room' ? 'active' : '', onClick: () => setTab('room') }, Icon('settings')),
                    h('button', { className: tab === 'library' ? 'active' : '', onClick: () => setTab('library') }, Icon('speaker'))
                ),
                h('div', { className: 'sidebar-content' },
                    tab === 'room' ? h(RoomPanel, { project, updProj, updZone, addZone, deleteZone, actZone, setActZone, disp, setDisp, selSpk, setSelSpk, library: project.library, probeValue }) : h(LibraryPanel, { selModel, setSelModel, library: project.library, updProj, onSaveSpeaker: handleSaveSpeaker, onDeleteSpeaker: handleDeleteSpeaker, wailsMode: true, onOpenFolder: () => Backend.OpenSpeakersFolder().catch(err => console.error("Failed to open speakers folder:", err)), onSelectFolder: handleSelectFolder })
                )
            ),
            h('section', { className: 'app-canvas-container' },
                // Startup project selection list
                !currentPath && project.speakers.length === 0 && recentFiles.length > 0 && h('div', { className: 'startup-pane' },
                    h('div', { className: 'recent-list' },
                        h('h3', null, 'Recent Projects'),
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
                        h('b', { style: { fontSize: '0.9rem', color: 'var(--accent-color)' } }, 'Listener Point'),
                        h('button', { style: { background: 'none', border: 'none', color: '#fff', opacity: 0.5, cursor: 'pointer', fontSize: '1.2rem' }, onClick: () => setShowProbePopup(false) }, '×')
                    ),
                    h('div', { style: { display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 12px' } },
                        h('span', { style: { opacity: 0.7 } }, 'SPL:'), h('span', { style: { color: '#38bdf8', fontWeight: 'bold' } }, probeValue.spl, ' dB'),
                        h('span', { style: { opacity: 0.7 } }, 'SNR:'), h('span', { style: { color: '#facc15', fontWeight: 'bold' } }, probeValue.snr, ' dB'),
                        h('span', { style: { opacity: 0.7, gridColumn: '1 / -1', height: '1px', background: 'rgba(255,255,255,0.1)', margin: '4px 0' } }),
                        h('span', { style: { opacity: 0.7 } }, 'Fidelity:'), h('span', { style: { color: probeValue.fidColor, fontWeight: 'bold' } }, probeValue.fidelity),
                        h('span', { style: { opacity: 0.7 } }, 'Response:'), h('span', { style: { fontWeight: 'bold' } }, `${probeValue.sysResMin} - ${probeValue.effResponseMax >= 1000 ? (probeValue.effResponseMax/1000).toFixed(1) + 'k' : probeValue.effResponseMax}Hz`),
                        h('span', { style: { opacity: 0.7 } }, 'Range:'), h('span', { style: { opacity: 0.8, fontSize: '0.8rem' } }, `${probeValue.sysRanMin} - ${probeValue.effRangeMax >= 1000 ? (probeValue.effRangeMax/1000).toFixed(1) + 'k' : probeValue.effRangeMax}Hz`)
                    )
                ),
                h('div', { className: 'heatmap-legend no-print' },
                    h('div', { style: { fontSize: '0.65rem', marginBottom: '8px', textAlign: 'center', fontWeight: 'bold', color: 'var(--accent-color)' } }, disp === 'spl' ? 'SPL (dB)' : 'SNR (dB)'),
                    h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
                        h('div', { className: 'legend-bar' }),
                        h('div', { className: 'legend-labels' }, (() => {
                            const splMin = project.heatmapRange?.min ?? 60;
                            const splMax = project.heatmapRange?.max ?? 100;
                            const snrMin = project.snrRange?.min ?? 5;
                            const snrMax = project.snrRange?.max ?? 40;
                            const lMax = disp === 'snr' ? snrMax : splMax;
                            const lMid = disp === 'snr' ? Math.round((snrMax + snrMin) / 2) : Math.round((splMax + splMin) / 2);
                            const lMin = disp === 'snr' ? snrMin : splMin;
                            return [
                                h('span', { key: 'max' }, lMax),
                                h('span', { key: 'mid' }, lMid),
                                h('span', { key: 'min' }, lMin)
                            ];
                        })())
                    )
                ),
                h(Canvas, { project: canvasProject, updProj, updZone, interactionMode, addSpk, actZone, setActZone, selSpk, setSelSpk, selVertex, setSelVertex, disp, library: project.library, isPrinting, centerToken, onProbeClick: toggleProbePopup })
            )
        ),

        // Toast Container
        h('div', { className: 'toast-container no-print' },
            toasts.map(t => h('div', { key: t.id, className: `toast toast-${t.type}` }, t.message))
        )
    );
};

export default App;
