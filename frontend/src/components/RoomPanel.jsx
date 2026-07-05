import React from 'react';
import Icon from '../assets/icons.jsx';
import Acoustics from '../acoustics.js';

const h = React.createElement;

export const RoomPanel = ({ project, updProj, updZone, addZone, deleteZone, actZone, setActZone, disp, setDisp, selSpk, setSelSpk, library, probeValue }) => {
    const z = project.zones.find(z => z.id === actZone);
    const s = project.speakers.find(s => s.id === selSpk);
    const m = s ? library.find(l => l.Model === s.model) : null;
    const p = project.probes[0];
    const bb = z ? Acoustics.getBoundingBox(z.vertices) : null;

    return h('div', null,
        h('div', { className: 'settings-group' },
            h('h3', null, 'Project Information'),
            h('div', { className: 'input-field' }, h('label', null, 'Project Name'), 
                h('input', { type: 'text', value: project.projectName || '', onChange: e => updProj({ projectName: e.target.value }), placeholder: 'Enter project name...' })
            )
        ),
        h('div', { className: 'settings-group' },
            h('h3', null, 'Simulation Settings'),
            h('div', { className: 'input-field' }, h('label', null, 'SPL Range (dB)'),
                h('div', { style: { display: 'flex', gap: '8px' } },
                    h('input', { 
                        type: 'number', 
                        value: (project.heatmapRange?.min === null || project.heatmapRange?.min === undefined) ? '' : project.heatmapRange.min, 
                        onChange: e => {
                            const val = e.target.value === '' ? null : parseFloat(e.target.value);
                            updProj({ heatmapRange: { ...project.heatmapRange, min: val } });
                        }, 
                        style: { flex: 1 }, 
                        placeholder: 'Min' 
                    }),
                    h('input', { 
                        type: 'number', 
                        value: (project.heatmapRange?.max === null || project.heatmapRange?.max === undefined) ? '' : project.heatmapRange.max, 
                        onChange: e => {
                            const val = e.target.value === '' ? null : parseFloat(e.target.value);
                            updProj({ heatmapRange: { ...project.heatmapRange, max: val } });
                        }, 
                        style: { flex: 1 }, 
                        placeholder: 'Max' 
                    })
                )
            ),
            h('div', { className: 'input-field' }, h('label', null, 'SNR Range (dB)'),
                h('div', { style: { display: 'flex', gap: '8px' } },
                    h('input', { 
                        type: 'number', 
                        value: (project.snrRange?.min === null || project.snrRange?.min === undefined) ? '' : project.snrRange.min, 
                        onChange: e => {
                            const val = e.target.value === '' ? null : parseFloat(e.target.value);
                            updProj({ snrRange: { ...project.snrRange, min: val } });
                        }, 
                        style: { flex: 1 }, 
                        placeholder: 'Min' 
                    }),
                    h('input', { 
                        type: 'number', 
                        value: (project.snrRange?.max === null || project.snrRange?.max === undefined) ? '' : project.snrRange.max, 
                        onChange: e => {
                            const val = e.target.value === '' ? null : parseFloat(e.target.value);
                            updProj({ snrRange: { ...project.snrRange, max: val } });
                        }, 
                        style: { flex: 1 }, 
                        placeholder: 'Max' 
                    })
                )
            ),
            h('div', { className: 'input-field' }, h('label', null, 'Target Frequency'), 
                h('select', { value: project.frequency, onChange: e => updProj({ frequency: e.target.value }) },
                    h('option', { value: 'broadband' }, 'Broadband (Avg)'),
                    h('option', { value: 'f1k' }, '1 kHz'),
                    h('option', { value: 'f2k' }, '2 kHz'),
                    h('option', { value: 'f4k' }, '4 kHz (Strict)')
                )
            ),
            h('div', { className: 'input-field' }, h('label', null, 'Display Mode'), 
                h('div', { className: 'toggle-group' },
                    h('button', { className: disp === 'spl' ? 'active' : '', onClick: () => setDisp('spl') }, 'SPL'),
                    h('button', { className: disp === 'snr' ? 'active' : '', onClick: () => setDisp('snr') }, 'SNR')
                )
            ),
            h('div', { className: 'input-field' }, h('label', null, 'Show Heatmap'),
                h('button', { 
                    className: 'btn-secondary ' + (project.showHeatmap ? 'active' : ''), 
                    style: { width: '100%', height: '36px', fontWeight: 'bold' },
                    onClick: () => updProj({ showHeatmap: !project.showHeatmap }) 
                }, project.showHeatmap ? 'ON' : 'OFF')
            ),
            h('div', { className: 'input-field' }, h('label', null, 'Ambient Noise (dB)'), h('input', { 
                type: 'number', 
                value: (project.ambientNoise === null || project.ambientNoise === undefined) ? '' : project.ambientNoise, 
                onChange: e => updProj({ ambientNoise: e.target.value === '' ? null : parseFloat(e.target.value) }) 
            })),
            h('div', { className: 'input-field' }, h('label', null, 'Grid Resolution (cm)'), h('input', { type: 'range', min: 0.1, max: 1, step: 0.05, value: project.gridSize, onChange: e => updProj({ gridSize: parseFloat(e.target.value) }) }))
        ),
        s && m && (() => {
            const hasHz = !!m.Taps;
            const hasLz = m.ProgramPower > 0;
            const activeMode = (!hasHz) ? 'low-z' : (hasLz ? s.mode : 'high-z');
            const activeTap = activeMode === 'low-z' ? m.ProgramPower : s.tap;

            return h('div', { className: 'settings-group', style: { border: '2px solid var(--accent-color)', padding: '12px', borderRadius: '12px', marginBottom: '20px' } },
                h('h3', { style: { color: 'var(--accent-color)', display: 'flex', alignItems: 'center', gap: '8px' } }, Icon('speaker'), 'Selected Speaker'),
                h('div', { style: { fontSize: '0.9rem', fontWeight: 'bold', marginBottom: '12px' } }, s.model),
                
                // Connection Mode Selection
                (hasHz && hasLz) ? h('div', { className: 'input-field' }, h('label', null, 'Connection Mode'),
                    h('div', { className: 'toggle-group' },
                        h('button', { className: activeMode === 'high-z' ? 'active' : '', onClick: () => {
                            const maxTap = Math.max(...m.Taps.split(',').map(Number));
                            updProj({ speakers: project.speakers.map(x => x.id === s.id ? { ...x, mode: 'high-z', tap: maxTap } : x) });
                        } }, 'High-Z'),
                        h('button', { className: activeMode === 'low-z' ? 'active' : '', onClick: () => updProj({ speakers: project.speakers.map(x => x.id === s.id ? { ...x, mode: 'low-z', tap: m.ProgramPower, lowZPower: null } : x) }) }, 'Low-Z')
                    )
                ) : h('div', { className: 'input-field' }, h('label', null, 'Connection Mode'), h('div', { style: { fontSize: '0.8rem', opacity: 0.8, padding: '8px' } }, hasHz ? 'High-Impedance Only' : 'Low-Impedance Only')),

                h('div', { className: 'input-field' }, h('label', null, activeMode === 'low-z' ? 'Amplifier Output Power (W)' : 'Tap (W)'), 
                    activeMode === 'low-z' ? h('input', {
                        type: 'number',
                        value: (s.lowZPower === null || s.lowZPower === undefined) ? (m.ProgramPower || '') : s.lowZPower,
                        onChange: e => {
                            const val = e.target.value === '' ? null : parseFloat(e.target.value);
                            updProj({ speakers: project.speakers.map(x => x.id === s.id ? { ...x, lowZPower: val } : x) });
                        }
                    }) :
                    h('select', { value: s.tap, onChange: e => updProj({ speakers: project.speakers.map(x => x.id === s.id ? { ...x, tap: parseFloat(e.target.value) } : x) }) },
                        (m.Taps || '0').toString().split(',').map(t => h('option', { key: t, value: t }, t.trim() + 'W'))
                    )
                ),
                h('div', { className: 'input-field' }, h('label', null, 'Mounting Height (cm)'), 
                    h('input', { 
                        type: 'number', 
                        value: (s.z === null || s.z === undefined) ? '' : Math.round(s.z * 100), 
                        onChange: e => {
                            const raw = e.target.value;
                            if (raw === '') {
                                updProj({ speakers: project.speakers.map(x => x.id === s.id ? { ...x, z: null } : x) });
                            } else {
                                const val = parseFloat(raw) / 100;
                                const clamped = Math.max(0, Math.min(z.height, val));
                                updProj({ speakers: project.speakers.map(x => x.id === s.id ? { ...x, z: clamped } : x) });
                            }
                        }
                    })
                ),
                h('div', { className: 'input-field' }, h('label', null, 'Speaker Status'),
                    h('button', { 
                        className: 'btn-secondary ' + (s.enabled !== false ? 'active' : ''), 
                        style: { width: '100%', height: '36px', fontWeight: 'bold' },
                        onClick: () => updProj({ speakers: project.speakers.map(x => x.id === s.id ? { ...x, enabled: s.enabled === false } : x) }) 
                    }, s.enabled !== false ? 'ON' : 'OFF')
                ),
                h('button', { className: 'btn-primary', style: { backgroundColor: 'var(--danger-color)', width: '100%', marginTop: '12px' }, onClick: () => { updProj({ speakers: project.speakers.filter(x => x.id !== s.id) }); setSelSpk(null); } }, Icon('trash'), ' Delete Speaker')
            );
        })(),
        !s && h('div', { className: 'settings-group' },
            h('h3', { style: { display: 'flex', justifyContent: 'space-between', cursor: 'pointer' }, onClick: addZone }, 'Zones', Icon('plus')),
            project.zones.map(item => h('div', { key: item.id, className: 'zone-item ' + (actZone === item.id ? 'active' : ''), onClick: () => setActZone(item.id) }, item.name))
        ),
        !s && z && h('div', { className: 'settings-group' },
            h('h3', null, 'Zone Properties'),
            h('div', { className: 'input-field' }, h('label', null, 'Zone Name'), h('input', { type: 'text', value: z.name, onChange: e => updZone(z.id, { name: e.target.value }) })),
            h('div', { className: 'input-field' }, h('label', null, 'Bounding Box Width (cm)'), h('div', { style: { padding: '8px 12px', backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: '6px', opacity: 0.8 } }, Math.round((bb.maxX - bb.minX) * 100) + ' cm')),
            h('div', { className: 'input-field' }, h('label', null, 'Bounding Box Depth (cm)'), h('div', { style: { padding: '8px 12px', backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: '6px', opacity: 0.8 } }, Math.round((bb.maxY - bb.minY) * 100) + ' cm')),
            h('div', { className: 'input-field' }, h('label', null, 'Ceiling Height (cm)'), h('input', { 
                type: 'number', 
                value: (z.height === null || z.height === undefined) ? '' : Math.round(z.height * 100), 
                onChange: e => {
                    const val = e.target.value === '' ? null : Math.max(0, parseFloat(e.target.value) / 100);
                    updZone(z.id, { height: val });
                }
            })),
            h('div', { className: 'input-field' }, h('label', null, 'Ear Level (cm)'), h('input', { 
                type: 'number', 
                value: (z.earLevel === null || z.earLevel === undefined) ? '' : Math.round(z.earLevel * 100), 
                onChange: e => {
                    const val = e.target.value === '' ? null : Math.max(0, parseFloat(e.target.value) / 100);
                    updZone(z.id, { earLevel: val });
                }
            })),
            project.zones.length > 1 && h('button', { className: 'btn-primary', style: { backgroundColor: 'var(--danger-color)', width: '100%', marginTop: '12px' }, onClick: () => deleteZone(z.id) }, Icon('trash'), ' Delete Zone')
        )
    );
};

export default RoomPanel;
