import React, { useState } from 'react';
import Icon from '../assets/icons.jsx';
import { parseSpeakersCSV } from '../utils/csvParser.js';

const h = React.createElement;

export const LibraryPanel = ({ selModel, setSelModel, library, getLibrary, updProj, onSaveSpeaker, onDeleteSpeaker, wailsMode = false, onOpenFolder, onSelectFolder }) => {
    const [isEditing, setIsEditing] = useState(false);
    const [editItem, setEditItem] = useState(null);

    /**
     * Export library to CSV.
     * Updated to include ALL pro specs including Band-specific data.
     */
    const exportCSV = () => {
        let csv = 'Model,Type,FormFactor,Sensitivity,Taps,MaxPower,ProgramPower,RespMin,RespMax,RangeMin,RangeMax,H_Beam,V_Beam,f1k,f2k,URL,ProBands\n';
        library.forEach(m => {
            // Encode Specs array to a simple string: start-end-di-sens;...
            const bandsStr = (m.Specs || []).map(s => `${s.start}-${s.end}-${s.di}-${s.sens}`).join(';');
            csv += `"${m.Model}","${m.Type || 'full-range'}","${m.FormFactor || 'ceiling'}",${m.Sensitivity},"${m.Taps || ''}",${m.MaxPower || 0},${m.ProgramPower || 0},${m.FreqResponse?.min || 80},${m.FreqResponse?.max || 16000},${m.FreqRange?.min || 60},${m.FreqRange?.max || 20000},${m.H_Beam || m.Profiles?.broadband},${m.V_Beam || m.Profiles?.f4k},${m.Profiles?.f1k || m.Profiles?.broadband},${m.Profiles?.f2k || m.Profiles?.broadband},"${m.url || ''}","${bandsStr}"\n`;
        });
        const b = new Blob([csv], { type: 'text/csv' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'speakers_full_pro.csv'; a.click();
    };

    /**
     * Import library from CSV.
     */
    const importCSV = (e) => {
        const f = e.target.files[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            try {
                const newLib = parseSpeakersCSV(ev.target.result);
                if (newLib.length) {
                    // ファイル読込は非同期なので、読込中に変わったライブラリを失わないよう、完了時点の最新を使う
                    const merged = [...(getLibrary ? getLibrary() : library)];
                    newLib.forEach(item => {
                        const idx = merged.findIndex(m => m.Model === item.Model);
                        if (idx >= 0) {
                            merged[idx] = item;
                        } else {
                            merged.push(item);
                        }
                        if (wailsMode && onSaveSpeaker) {
                            onSaveSpeaker(item);
                        }
                    });
                    updProj({ library: merged });
                }
            } catch (err) { alert('CSV Import failed. Check format.'); }
        };
        reader.readAsText(f);
    };

    const saveEdit = (item) => {
        const idx = library.findIndex(m => m.Model === editItem?.Model);
        let newLib = [...library];
        
        // Handle speaker model renaming (only if editing an existing speaker)
        if (idx >= 0 && editItem.Model !== item.Model) {
            newLib.splice(idx, 1);
            newLib.push(item);
            if (wailsMode && onDeleteSpeaker) {
                onDeleteSpeaker(editItem.Model);
            }
        } else {
            if (idx >= 0) newLib[idx] = item; else newLib.push(item);
        }
        
        updProj({ library: newLib });
        setEditItem(null);

        // If Wails desktop mode, save speaker to file
        if (wailsMode && onSaveSpeaker) {
            onSaveSpeaker(item);
        }
    };

    const handleDelete = (modelName) => {
        const confirmDelete = window.confirm(`Are you sure you want to delete ${modelName}?`);
        if (!confirmDelete) return;

        updProj({ library: library.filter(l => l.Model !== modelName) });
        
        // If Wails desktop mode, delete speaker file
        if (wailsMode && onDeleteSpeaker) {
            onDeleteSpeaker(modelName);
        }
    };

    if (editItem) {
        const isBox = editItem.FormFactor === 'box';
        const isReqValid = editItem.Model && editItem.Sensitivity > 0 && (editItem.Taps || editItem.ProgramPower > 0);

        return h('div', { className: 'settings-group' },
            h('h3', null, 'Edit Speaker'),
            h('div', { className: 'input-field' }, h('label', null, h('span', { style: { color: 'var(--danger-color)' } }, '* '), 'Model Name'), h('input', { type: 'text', value: editItem.Model, onChange: e => setEditItem({ ...editItem, Model: e.target.value }) })),
            h('div', { className: 'input-field' }, 
                h('label', null, 'Speaker Type'), 
                h('select', { 
                    value: editItem.Type || 'full-range', 
                    onChange: e => {
                        const type = e.target.value;
                        const profiles = type === 'subwoofer' ? { broadband: 180, f1k: 180, f2k: 180, f4k: 180 } : editItem.Profiles;
                        setEditItem({ ...editItem, Type: type, Profiles: profiles });
                    },
                    style: { width: '100%', padding: '8px', borderRadius: '6px', backgroundColor: '#1e293b', color: '#fff', border: '1px solid rgba(255,255,255,0.1)' }
                }, 
                    h('option', { value: 'full-range', style: { color: '#fff', background: '#1e293b' } }, 'Full-Range Speaker'),
                    h('option', { value: 'subwoofer', style: { color: '#fff', background: '#1e293b' } }, 'Subwoofer')
                )
            ),
            h('div', { className: 'input-field' }, 
                h('label', null, 'Form Factor (Placement)'), 
                h('select', { 
                    value: editItem.FormFactor || 'ceiling', 
                    onChange: e => {
                        const ff = e.target.value;
                        setEditItem({ ...editItem, FormFactor: ff });
                    },
                    style: { width: '100%', padding: '8px', borderRadius: '6px', backgroundColor: '#1e293b', color: '#fff', border: '1px solid rgba(255,255,255,0.1)' }
                }, 
                    h('option', { value: 'ceiling', style: { color: '#fff', background: '#1e293b' } }, 'Ceiling Speaker'),
                    h('option', { value: 'box', style: { color: '#fff', background: '#1e293b' } }, 'Surface/Box Speaker')
                )
            ),
            h('div', { className: 'input-field' }, h('label', null, h('span', { style: { color: 'var(--danger-color)' } }, '* '), 'Sensitivity (1W/1m)'), h('input', { 
                type: 'number', 
                value: (editItem.Sensitivity === null || editItem.Sensitivity === undefined) ? '' : editItem.Sensitivity, 
                onChange: e => setEditItem({ ...editItem, Sensitivity: e.target.value === '' ? null : parseFloat(e.target.value) }) 
            })),
            h('div', { className: 'input-field' }, h('label', null, 'Taps (W, comma separated)'), h('input', { type: 'text', value: editItem.Taps || '', onChange: e => setEditItem({ ...editItem, Taps: e.target.value }) })),
            h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' } },
                h('div', { className: 'input-field' }, h('label', null, 'Continuous (W)'), h('input', { 
                    type: 'number', 
                    value: (editItem.MaxPower === null || editItem.MaxPower === undefined) ? '' : editItem.MaxPower, 
                    onChange: e => setEditItem({ ...editItem, MaxPower: e.target.value === '' ? null : parseFloat(e.target.value) }) 
                })),
                h('div', { className: 'input-field' }, h('label', null, 'Program (W)'), h('input', { 
                    type: 'number', 
                    value: (editItem.ProgramPower === null || editItem.ProgramPower === undefined) ? '' : editItem.ProgramPower, 
                    onChange: e => setEditItem({ ...editItem, ProgramPower: e.target.value === '' ? null : parseFloat(e.target.value) }) 
                }))
            ),
            h('div', { className: 'input-field', style: { fontSize: '0.65rem', opacity: 0.6, marginTop: '-8px' } }, 'Note: Either Taps or Program Power is required.'),
            h('div', { className: 'input-field' }, h('label', null, 'Product URL'), h('input', { type: 'text', value: editItem.url || '', onChange: e => setEditItem({ ...editItem, url: e.target.value }) })),
            
            editItem.Type === 'subwoofer' ? h('div', { style: { padding: '10px', backgroundColor: 'rgba(56,189,248,0.1)', borderRadius: '6px', marginTop: '15px', fontSize: '0.75rem', color: '#38bdf8' } }, Icon('activity'), ' Subwoofer: Coverage is fixed to 180\u00B0.') : 
            h('div', null,
                h('h4', { style: { marginTop: '15px', marginBottom: '8px', fontSize: '0.8rem' } }, 'Coverage Angles (\u00B0)'),
                h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', alignItems: 'flex-start' } },
                    h('div', { className: 'input-field' }, 
                        h('label', null, h('span', { style: { color: 'var(--danger-color)' } }, '* '), isBox ? 'Horizontal (H)' : 'Broadband (Avg.)'), 
                        h('input', { 
                            type: 'number', 
                            value: isBox ? ((editItem.H_Beam === null || editItem.H_Beam === undefined) ? '' : editItem.H_Beam) : ((editItem.Profiles?.broadband === null || editItem.Profiles?.broadband === undefined) ? '' : editItem.Profiles.broadband), 
                            onChange: e => {
                                const raw = e.target.value;
                                const val = raw === '' ? null : parseFloat(raw);
                                if (isBox) {
                                    setEditItem({ ...editItem, H_Beam: val });
                                } else {
                                    const isAuto4k = !editItem._manual4k;
                                    setEditItem({ 
                                        ...editItem, 
                                        Profiles: { 
                                            ...editItem.Profiles, 
                                            broadband: val, 
                                            f4k: (isAuto4k && val !== null) ? Math.round(val * 0.75) : (editItem.Profiles?.f4k) 
                                        } 
                                    });
                                }
                            } 
                        })
                    ),
                    h('div', { className: 'input-field' }, 
                        h('label', null, isBox ? h('span', null, h('span', { style: { color: 'var(--danger-color)' } }, '* '), 'Vertical (V)') : `4kHz (Strict / ${editItem._manual4k ? 'Manual' : 'Auto'})`), 
                        h('input', { 
                            type: 'number', 
                            value: isBox ? ((editItem.V_Beam === null || editItem.V_Beam === undefined) ? '' : editItem.V_Beam) : ((editItem.Profiles?.f4k === null || editItem.Profiles?.f4k === undefined) ? '' : editItem.Profiles.f4k), 
                            style: { 
                                opacity: (!isBox && !editItem._manual4k) ? 0.7 : 1, 
                                fontStyle: (!isBox && !editItem._manual4k) ? 'italic' : 'normal' 
                            }, 
                            onChange: e => {
                                const val = e.target.value === '' ? null : parseFloat(e.target.value);
                                if (isBox) {
                                    setEditItem({ ...editItem, V_Beam: val });
                                } else {
                                    setEditItem({ 
                                        ...editItem, 
                                        _manual4k: true, 
                                        Profiles: { ...editItem.Profiles, f4k: val } 
                                    });
                                }
                            } 
                        })
                    )
                )
            ),

            h('div', { className: 'settings-group' },
                h('h3', { style: { fontSize: '0.8rem', marginBottom: '8px' } }, 'Frequency Capabilities (Hz)'),
                h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '8px' } },
                    h('div', { className: 'input-field' },
                        h('label', null, 'Range Min (-10dB)'),
                        h('input', { 
                            type: 'number', 
                            value: (editItem.FreqRange?.min === null || editItem.FreqRange?.min === undefined) ? '' : editItem.FreqRange.min, 
                            onChange: e => setEditItem({ ...editItem, FreqRange: { ...editItem.FreqRange, min: e.target.value === '' ? null : parseInt(e.target.value) } }) 
                        })
                    ),
                    h('div', { className: 'input-field' },
                        h('label', null, 'Range Max (-10dB)'),
                        h('input', { 
                            type: 'number', 
                            value: (editItem.FreqRange?.max === null || editItem.FreqRange?.max === undefined) ? '' : editItem.FreqRange.max, 
                            onChange: e => setEditItem({ ...editItem, FreqRange: { ...editItem.FreqRange, max: e.target.value === '' ? null : parseInt(e.target.value) } }) 
                        })
                    )
                ),
                h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' } },
                    h('div', { className: 'input-field' },
                        h('label', null, 'Response Min (±3dB)'),
                        h('input', { 
                            type: 'number', 
                            value: (editItem.FreqResponse?.min === null || editItem.FreqResponse?.min === undefined) ? '' : editItem.FreqResponse.min, 
                            onChange: e => setEditItem({ ...editItem, FreqResponse: { ...editItem.FreqResponse, min: e.target.value === '' ? null : parseInt(e.target.value) } }) 
                        })
                    ),
                    h('div', { className: 'input-field' },
                        h('label', null, 'Response Max (±3dB)'),
                        h('input', { 
                            type: 'number', 
                            value: (editItem.FreqResponse?.max === null || editItem.FreqResponse?.max === undefined) ? '' : editItem.FreqResponse.max, 
                            onChange: e => setEditItem({ ...editItem, FreqResponse: { ...editItem.FreqResponse, max: e.target.value === '' ? null : parseInt(e.target.value) } }) 
                        })
                    )
                )
            ),

            h('div', null,
                h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '15px', marginBottom: '8px' } },
                    h('h4', { style: { margin: 0, fontSize: '0.8rem' } }, 'Pro Specs (DI & Sensitivity Offset)'),
                    h('button', { className: 'btn-secondary', style: { padding: '2px 8px', fontSize: '0.65rem' }, onClick: () => setEditItem({ ...editItem, Specs: [...(editItem.Specs || []), { start: 1000, end: 16000, di: 7.6, sens: 0 }] }) }, '+ Add Band')
                ),
                (editItem.Specs || []).length > 0 && h('div', { style: { display: 'grid', gridTemplateColumns: '85px 85px 1fr 1fr 30px', gap: '4px', marginBottom: '4px', opacity: 0.6, fontSize: '0.6rem', textAlign: 'center' } },
                    h('div', null, 'Start (Hz)'), h('div', null, 'End (Hz)'), h('div', null, 'DI'), h('div', null, 'Sens'), h('div', null, '')
                ),
                (editItem.Specs || []).map((sp, i) => h('div', { key: i, style: { display: 'grid', gridTemplateColumns: '85px 85px 1fr 1fr 30px', gap: '4px', marginBottom: '4px', alignItems: 'center' } },
                    h('div', { className: 'input-field', style: { marginBottom: 0 } }, h('input', { 
                        type: 'number', 
                        style: { padding: '4px' }, 
                        value: (sp.start === null || sp.start === undefined) ? '' : sp.start, 
                        onChange: e => {
                            const n = editItem.Specs.map((spec, idx) => idx === i ? { ...spec, start: e.target.value === '' ? null : parseInt(e.target.value) } : spec);
                            setEditItem({ ...editItem, Specs: n });
                        }
                    })),
                    h('div', { className: 'input-field', style: { marginBottom: 0 } }, h('input', { 
                        type: 'number', 
                        style: { padding: '4px' }, 
                        value: (sp.end === null || sp.end === undefined) ? '' : sp.end, 
                        onChange: e => {
                            const n = editItem.Specs.map((spec, idx) => idx === i ? { ...spec, end: e.target.value === '' ? null : parseInt(e.target.value) } : spec);
                            setEditItem({ ...editItem, Specs: n });
                        }
                    })),
                    h('div', { className: 'input-field', style: { marginBottom: 0 } }, h('input', { 
                        type: 'number', 
                        style: { padding: '4px' }, 
                        step: '0.1', 
                        value: (sp.di === null || sp.di === undefined) ? '' : sp.di, 
                        onChange: e => {
                            const n = editItem.Specs.map((spec, idx) => idx === i ? { ...spec, di: e.target.value === '' ? null : parseFloat(e.target.value) } : spec);
                            setEditItem({ ...editItem, Specs: n });
                        }
                    })),
                    h('div', { className: 'input-field', style: { marginBottom: 0 } }, h('input', { 
                        type: 'number', 
                        style: { padding: '4px' }, 
                        step: '0.1', 
                        value: (sp.sens === null || sp.sens === undefined) ? '' : sp.sens, 
                        onChange: e => {
                            const n = editItem.Specs.map((spec, idx) => idx === i ? { ...spec, sens: e.target.value === '' ? null : parseFloat(e.target.value) } : spec);
                            setEditItem({ ...editItem, Specs: n });
                        }
                    })),
                    h('button', { className: 'btn-secondary', style: { padding: '4px', color: 'var(--danger-color)' }, onClick: () => { const n = editItem.Specs.filter((_, idx) => idx !== i); setEditItem({ ...editItem, Specs: n }); } }, Icon('trash'))
                )),
                (editItem.Specs || []).length === 0 && h('div', { style: { fontSize: '0.65rem', opacity: 0.5, fontStyle: 'italic' } }, 'No band-specific data (using defaults).')
            ),
            h('div', { style: { display: 'flex', gap: '8px', marginTop: '20px' } },
                h('button', { className: 'btn-primary', style: { flex: 1, opacity: isReqValid ? 1 : 0.5, cursor: isReqValid ? 'pointer' : 'not-allowed' }, onClick: () => isReqValid && saveEdit(editItem) }, 'Save'),
                h('button', { className: 'btn-secondary', style: { flex: 1 }, onClick: () => setEditItem(null) }, 'Cancel')
            )
        );
    }

    return h('div', { className: 'settings-group' },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' } },
            h('h3', { style: { margin: 0 } }, 'Speaker Library'),
            h('button', { className: 'btn-secondary', style: { fontSize: '0.7rem', padding: '6px 12px', backgroundColor: isEditing ? 'var(--accent-color)' : 'rgba(255,255,255,0.05)', color: isEditing ? '#fff' : 'inherit' }, onClick: () => setIsEditing(!isEditing) }, Icon(isEditing ? 'x' : 'settings'), isEditing ? ' Done' : ' Manage')
        ),
        isEditing ? h('div', null,
            h('div', { style: { display: 'flex', gap: '8px', marginBottom: '10px' } },
                h('button', { className: 'btn-secondary', style: { flex: 1, fontSize: '0.65rem', padding: '6px' }, onClick: exportCSV }, Icon('save'), ' Export CSV (Bulk)'),
                h('label', { className: 'btn-secondary', style: { flex: 1, fontSize: '0.65rem', padding: '6px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', cursor: 'pointer' } }, Icon('plus'), ' Import CSV (Bulk)', h('input', { type: 'file', hidden: true, accept: '.csv', onChange: importCSV }))
            ),
            h('div', { style: { display: 'flex', gap: '8px', marginBottom: '15px' } },
                (wailsMode && onOpenFolder) && h('button', { className: 'btn-secondary', style: { flex: 1, fontSize: '0.7rem', padding: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }, onClick: onOpenFolder }, Icon('folder'), ' Open Location'),
                (wailsMode && onSelectFolder) && h('button', { className: 'btn-secondary', style: { flex: 1, fontSize: '0.7rem', padding: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }, onClick: onSelectFolder }, Icon('settings'), ' Change Folder...')
            ),
            h('button', { className: 'btn-primary', style: { width: '100%', marginBottom: '15px' }, onClick: () => setEditItem({ Model: 'New Speaker', Type: 'full-range', FormFactor: 'ceiling', Sensitivity: 89, Taps: '30,15,7.5', MaxPower: 40, ProgramPower: 80, FreqResponse: { min: 80, max: 16000 }, FreqRange: { min: 60, max: 20000 }, Profiles: { broadband: 120, f1k: 120, f2k: 110, f4k: 90 }, Specs: [], url: '' }) }, Icon('plus'), ' Add New Speaker'),
            library.map(m => h('div', { key: m.Model, className: 'speaker-card', style: { display: 'flex', alignItems: 'center', gap: '12px', cursor: 'default', padding: '12px' } },
                h('div', { style: { flex: 1, fontSize: '0.85rem', fontWeight: 600 } }, m.Model, h('span', { style: { fontSize: '0.65rem', marginLeft: '6px', opacity: 0.6 } }, m.Type === 'subwoofer' ? '[SUB]' : m.FormFactor === 'box' ? '[BOX]' : '')),
                h('div', { style: { display: 'flex', gap: '6px' } },
                    h('button', { className: 'btn-secondary', style: { padding: '8px' }, onClick: () => setEditItem(m) }, Icon('settings')),
                    h('button', { className: 'btn-secondary', style: { padding: '8px', color: 'var(--danger-color)', borderColor: 'rgba(244,63,94,0.3)' }, onClick: () => handleDelete(m.Model) }, Icon('trash'))
                )
            ))
        ) : h('div', null,
            h('p', { style: { fontSize: '0.7rem', color: 'var(--text-secondary)', marginBottom: '12px' } }, 'Drag speakers onto the canvas.'),
            library.map(m => h('div', { 
                key: m.Model, 
                className: 'speaker-card ' + (selModel === m.Model ? 'selected' : ''), 
                onClick: () => setSelModel(m.Model),
                draggable: true,
                onDragStart: (e) => e.dataTransfer.setData('model', m.Model)
            },
                h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
                    h('div', null,
                        h('div', { style: { fontWeight: 600, fontSize: '0.85rem' } }, m.Model),
                        h('div', { style: { fontSize: '0.7rem', color: 'var(--text-secondary)' } }, (m.Profiles?.broadband ?? m.H_Beam ?? 90) + '\u00B0 (Avg)')
                    ),
                    m.url && h('a', { href: m.url, target: '_blank', onClick: e => e.stopPropagation(), style: { color: 'var(--accent-color)' } }, Icon('mouse'))
                )
            ))
        )
    );
};

export default LibraryPanel;
