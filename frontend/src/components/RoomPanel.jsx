import React from 'react';
import Icon from '../assets/icons.jsx';
import Acoustics from '../acoustics.js';
import { isAutoLayoutModel } from '../utils/autoLayout.js';
import { effectiveCeilingHeight, effectiveMountHeight } from '../utils/mountHeight.js';

const h = React.createElement;

// 配置密度の選択肢。label と desc は文言のキー(文は utils/messages.js)。
const DENSITY_OPTIONS = [
    { value: 'x2', label: 'density.x2', desc: 'density.x2Desc' },
    { value: 'x1.4', label: 'density.x14', desc: 'density.x14Desc' },
    { value: 'e2e', label: 'density.e2e', desc: 'density.e2eDesc' },
    { value: 'maxOverlap', label: 'density.max', desc: 'density.maxDesc' }
];

export const RoomPanel = ({ t, project, updProj, updZone, addZone, deleteZone, actZone, setActZone, disp, setDisp, selSpk, setSelSpk, library, probeValue, selModel, onAutoLayout, onClearAutoLayout, autoCountFor }) => {
    const [al, setAl] = React.useState({ model: '', mode: 'e2e', pattern: 'square', replaceManual: false });
    const ceilingModels = (library || []).filter(isAutoLayoutModel);
    // 選択中の機種が天井型ならそれを、そうでなければ最初の天井型を既定にする
    const alModel = ceilingModels.some(m => m.Model === al.model) ? al.model
        : (ceilingModels.some(m => m.Model === selModel) ? selModel : (ceilingModels[0]?.Model || ''));
    const alDesc = DENSITY_OPTIONS.find(o => o.value === al.mode)?.desc;
    const z = project.zones.find(z => z.id === actZone);
    const s = project.speakers.find(s => s.id === selSpk);
    const m = s ? library.find(l => l.Model === s.model) : null;
    const p = project.probes[0];
    const bb = z ? Acoustics.getBoundingBox(z.vertices) : null;

    return h('div', null,
        h('div', { className: 'settings-group' },
            h('h3', null, t('room.projectInfo')),
            h('div', { className: 'input-field' }, h('label', null, t('room.projectName')), 
                h('input', { type: 'text', value: project.projectName || '', onChange: e => updProj({ projectName: e.target.value }), placeholder: t('room.projectNameHint') })
            )
        ),
        h('div', { className: 'settings-group' },
            h('h3', null, t('room.simulation')),
            h('div', { className: 'input-field' }, h('label', null, t('room.splRange')),
                h('div', { style: { display: 'flex', gap: '8px' } },
                    h('input', { 
                        type: 'number', 
                        value: (project.heatmapRange?.min === null || project.heatmapRange?.min === undefined) ? '' : project.heatmapRange.min, 
                        onChange: e => {
                            const val = e.target.value === '' ? null : parseFloat(e.target.value);
                            updProj({ heatmapRange: { ...project.heatmapRange, min: val } });
                        }, 
                        style: { flex: 1 }, 
                        placeholder: t('room.min') 
                    }),
                    h('input', { 
                        type: 'number', 
                        value: (project.heatmapRange?.max === null || project.heatmapRange?.max === undefined) ? '' : project.heatmapRange.max, 
                        onChange: e => {
                            const val = e.target.value === '' ? null : parseFloat(e.target.value);
                            updProj({ heatmapRange: { ...project.heatmapRange, max: val } });
                        }, 
                        style: { flex: 1 }, 
                        placeholder: t('room.max') 
                    })
                )
            ),
            h('div', { className: 'input-field' }, h('label', null, t('room.snrRange')),
                h('div', { style: { display: 'flex', gap: '8px' } },
                    h('input', { 
                        type: 'number', 
                        value: (project.snrRange?.min === null || project.snrRange?.min === undefined) ? '' : project.snrRange.min, 
                        onChange: e => {
                            const val = e.target.value === '' ? null : parseFloat(e.target.value);
                            updProj({ snrRange: { ...project.snrRange, min: val } });
                        }, 
                        style: { flex: 1 }, 
                        placeholder: t('room.min') 
                    }),
                    h('input', { 
                        type: 'number', 
                        value: (project.snrRange?.max === null || project.snrRange?.max === undefined) ? '' : project.snrRange.max, 
                        onChange: e => {
                            const val = e.target.value === '' ? null : parseFloat(e.target.value);
                            updProj({ snrRange: { ...project.snrRange, max: val } });
                        }, 
                        style: { flex: 1 }, 
                        placeholder: t('room.max') 
                    })
                )
            ),
            h('div', { className: 'input-field' }, h('label', null, t('room.frequency')), 
                h('select', { value: project.frequency, onChange: e => updProj({ frequency: e.target.value }) },
                    h('option', { value: 'broadband' }, t('room.broadband')),
                    h('option', { value: 'f1k' }, '1 kHz'),
                    h('option', { value: 'f2k' }, '2 kHz'),
                    h('option', { value: 'f4k' }, t('room.f4k'))
                )
            ),
            h('div', { className: 'input-field' }, h('label', null, t('room.displayMode')), 
                h('div', { className: 'toggle-group' },
                    h('button', { className: disp === 'spl' ? 'active' : '', onClick: () => setDisp('spl') }, 'SPL'),
                    h('button', { className: disp === 'snr' ? 'active' : '', onClick: () => setDisp('snr') }, 'SNR')
                )
            ),
            h('div', { className: 'input-field' }, h('label', null, t('room.showHeatmap')),
                h('button', { 
                    className: 'btn-secondary ' + (project.showHeatmap ? 'active' : ''), 
                    style: { width: '100%', height: '36px', fontWeight: 'bold' },
                    onClick: () => updProj({ showHeatmap: !project.showHeatmap }) 
                }, project.showHeatmap ? 'ON' : 'OFF')
            ),
            h('div', { className: 'input-field' }, h('label', null, t('room.ambientNoise')), h('input', { 
                type: 'number', 
                value: (project.ambientNoise === null || project.ambientNoise === undefined) ? '' : project.ambientNoise, 
                onChange: e => updProj({ ambientNoise: e.target.value === '' ? null : parseFloat(e.target.value) }) 
            })),
            h('div', { className: 'input-field' }, h('label', null, t('room.grid')), h('input', { type: 'range', min: 0.1, max: 1, step: 0.05, value: project.gridSize, onChange: e => updProj({ gridSize: parseFloat(e.target.value) }) }))
        ),
        s && m && (() => {
            const ceiling = effectiveCeilingHeight(Acoustics.getSpeakerZone(s, project.zones)?.height);
            const hasHz = !!m.Taps;
            const hasLz = m.ProgramPower > 0;
            const activeMode = (!hasHz) ? 'low-z' : (hasLz ? s.mode : 'high-z');
            const activeTap = activeMode === 'low-z' ? m.ProgramPower : s.tap;

            return h('div', { className: 'settings-group', style: { border: '2px solid var(--accent-color)', padding: '12px', borderRadius: '12px', marginBottom: '20px' } },
                h('h3', { style: { color: 'var(--accent-color)', display: 'flex', alignItems: 'center', gap: '8px' } }, Icon('speaker'), t('room.selectedSpeaker')),
                h('div', { style: { fontSize: '0.9rem', fontWeight: 'bold', marginBottom: '12px' } }, s.model),
                
                // Connection Mode Selection
                (hasHz && hasLz) ? h('div', { className: 'input-field' }, h('label', null, t('room.connection')),
                    h('div', { className: 'toggle-group' },
                        h('button', { className: activeMode === 'high-z' ? 'active' : '', onClick: () => {
                            const maxTap = Math.max(...m.Taps.split(',').map(Number));
                            updProj({ speakers: project.speakers.map(x => x.id === s.id ? { ...x, mode: 'high-z', tap: maxTap } : x) });
                        } }, 'High-Z'),
                        h('button', { className: activeMode === 'low-z' ? 'active' : '', onClick: () => updProj({ speakers: project.speakers.map(x => x.id === s.id ? { ...x, mode: 'low-z', tap: m.ProgramPower, lowZPower: null } : x) }) }, 'Low-Z')
                    )
                ) : h('div', { className: 'input-field' }, h('label', null, t('room.connection')), h('div', { style: { fontSize: '0.8rem', opacity: 0.8, padding: '8px' } }, hasHz ? t('room.highOnly') : t('room.lowOnly'))),

                h('div', { className: 'input-field' }, h('label', null, activeMode === 'low-z' ? t('room.ampPower') : t('room.tap')), 
                    activeMode === 'low-z' ? h('input', {
                        type: 'number',
                        value: (s.lowZPower === null || s.lowZPower === undefined) ? (m.ProgramPower || '') : s.lowZPower,
                        onChange: e => {
                            const val = e.target.value === '' ? null : parseFloat(e.target.value);
                            updProj({ speakers: project.speakers.map(x => x.id === s.id ? { ...x, lowZPower: val } : x) });
                        }
                    }) :
                    h('select', { value: s.tap, onChange: e => updProj({ speakers: project.speakers.map(x => x.id === s.id ? { ...x, tap: parseFloat(e.target.value) } : x) }) },
                        (m.Taps || '0').toString().split(',').map(tap => h('option', { key: tap, value: tap }, tap.trim() + 'W'))
                    )
                ),
                h('div', { className: 'input-field' }, h('label', null, t('room.mountHeight')), 
                    h('input', { 
                        type: 'number', 
                        value: s.z == null ? '' : Math.round(effectiveMountHeight(s.z, ceiling) * 100),
                        placeholder: String(Math.round(ceiling * 100)),
                        onChange: e => {
                            const value = e.target.valueAsNumber / 100;
                            const height = !Number.isFinite(value) || value >= ceiling ? null : Math.max(0, value);
                            updProj({ speakers: project.speakers.map(x => x.id === s.id ? { ...x, z: height } : x) });
                        }
                    })
                ),
                h('div', { className: 'input-field' }, h('label', null, t('room.speakerStatus')),
                    h('button', { 
                        className: 'btn-secondary ' + (s.enabled !== false ? 'active' : ''), 
                        style: { width: '100%', height: '36px', fontWeight: 'bold' },
                        onClick: () => updProj({ speakers: project.speakers.map(x => x.id === s.id ? { ...x, enabled: s.enabled === false } : x) }) 
                    }, s.enabled !== false ? 'ON' : 'OFF')
                ),
                h('button', { className: 'btn-primary', style: { backgroundColor: 'var(--btn-delete-bg)', color: 'var(--btn-danger-text)', width: '100%', marginTop: '12px' }, onClick: () => { updProj({ speakers: project.speakers.filter(x => x.id !== s.id) }); setSelSpk(null); } }, Icon('trash'), ' ', t('room.deleteSpeaker'))
            );
        })(),
        !s && h('div', { className: 'settings-group' },
            h('h3', { style: { display: 'flex', justifyContent: 'space-between', cursor: 'pointer' }, onClick: addZone }, t('room.zones'), Icon('plus')),
            project.zones.map(item => h('div', { key: item.id, className: 'zone-item ' + (actZone === item.id ? 'active' : ''), onClick: () => setActZone(item.id) }, item.name))
        ),
        !s && z && h('div', { className: 'settings-group' },
            h('h3', null, t('room.zoneProps')),
            h('div', { className: 'input-field' }, h('label', null, t('room.zoneName')), h('input', { type: 'text', value: z.name, onChange: e => updZone(z.id, { name: e.target.value }) })),
            h('div', { className: 'input-field' }, h('label', null, t('room.boxWidth')), h('div', { style: { padding: '8px 12px', backgroundColor: 'var(--surface-subtle)', borderRadius: '6px', opacity: 0.8 } }, Math.round((bb.maxX - bb.minX) * 100) + ' cm')),
            h('div', { className: 'input-field' }, h('label', null, t('room.boxDepth')), h('div', { style: { padding: '8px 12px', backgroundColor: 'var(--surface-subtle)', borderRadius: '6px', opacity: 0.8 } }, Math.round((bb.maxY - bb.minY) * 100) + ' cm')),
            h('div', { className: 'input-field' }, h('label', null, t('room.ceilingHeight')), h('input', { 
                type: 'number', 
                value: (z.height === null || z.height === undefined) ? '' : Math.round(z.height * 100), 
                onChange: e => {
                    const val = e.target.value === '' ? null : Math.max(0, parseFloat(e.target.value) / 100);
                    updZone(z.id, { height: val });
                }
            })),
            h('div', { className: 'input-field' }, h('label', null, t('room.earLevel')), h('input', { 
                type: 'number', 
                value: (z.earLevel === null || z.earLevel === undefined) ? '' : Math.round(z.earLevel * 100), 
                onChange: e => {
                    const val = e.target.value === '' ? null : Math.max(0, parseFloat(e.target.value) / 100);
                    updZone(z.id, { earLevel: val });
                }
            })),
            project.zones.length > 1 && h('button', { className: 'btn-primary', style: { backgroundColor: 'var(--btn-delete-bg)', color: 'var(--btn-danger-text)', width: '100%', marginTop: '12px' }, onClick: () => deleteZone(z.id) }, Icon('trash'), ' ', t('room.deleteZone'))
        ),
        !s && z && h('div', { className: 'settings-group' },
            h('h3', null, t('room.autoLayout')),
            ceilingModels.length === 0
                ? h('div', { style: { fontSize: '0.8rem', opacity: 0.8 } }, t('room.noCeiling'))
                : [
                    h('div', { key: 'm', className: 'input-field' }, h('label', null, t('room.speakerModel')),
                        h('select', { value: alModel, onChange: e => setAl({ ...al, model: e.target.value }) },
                            ceilingModels.map(m => h('option', { key: m.Model, value: m.Model }, m.Model)))),
                    h('div', { key: 'd', className: 'input-field' }, h('label', null, t('room.density')),
                        h('select', { value: al.mode, onChange: e => setAl({ ...al, mode: e.target.value }) },
                            DENSITY_OPTIONS.map(o => h('option', { key: o.value, value: o.value }, t(o.label)))),
                        h('div', { style: { fontSize: '0.7rem', opacity: 0.7, marginTop: '4px', lineHeight: 1.4 } }, alDesc && t(alDesc))),
                    h('div', { key: 'p', className: 'input-field' }, h('label', null, t('room.pattern')),
                        h('div', { className: 'toggle-group' },
                            h('button', { className: al.pattern === 'square' ? 'active' : '', onClick: () => setAl({ ...al, pattern: 'square' }) }, t('room.square')),
                            h('button', { className: al.pattern === 'staggered' ? 'active' : '', onClick: () => setAl({ ...al, pattern: 'staggered' }) }, t('room.staggered')))),
                    h('label', { key: 'r', style: { display: 'flex', gap: '8px', alignItems: 'center', fontSize: '0.75rem', margin: '8px 0', cursor: 'pointer' } },
                        h('input', { type: 'checkbox', checked: al.replaceManual, onChange: e => setAl({ ...al, replaceManual: e.target.checked }) }),
                        t('room.replaceManual')),
                    h('button', { key: 'g', className: 'btn-primary', style: { width: '100%', justifyContent: 'center' }, onClick: () => onAutoLayout(z.id, { model: alModel, mode: al.mode, pattern: al.pattern, replaceManual: al.replaceManual }) }, Icon('speaker'), ' ', t('room.generate'))
                ],
            // 対象機種がライブラリから無くなっても、残っている自動配置は消せるようにする
            autoCountFor(z.id) > 0 && h('button', { className: 'btn-secondary', style: { width: '100%', justifyContent: 'center', marginTop: '8px' }, onClick: () => onClearAutoLayout(z.id) }, Icon('trash'), ' ', t('room.clearAuto', { n: autoCountFor(z.id) }))
        )
    );
};

export default RoomPanel;
