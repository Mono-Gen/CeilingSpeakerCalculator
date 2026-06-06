/**
 * Parse a line of CSV handling quoted commas.
 */
export const parseCSVLine = (line) => {
    const result = [];
    let current = '';
    let inQuote = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') inQuote = !inQuote;
        else if (ch === ',' && !inQuote) { result.push(current.trim()); current = ''; }
        else current += ch;
    }
    result.push(current.trim());
    return result;
};

/**
 * Parse full CSV content and return a list of speaker objects.
 */
export const parseSpeakersCSV = (csvText) => {
    if (!csvText) return [];
    
    const lines = csvText.split('\n');
    return lines.slice(1).filter(l => l.trim() && !l.startsWith('#')).map(line => {
        const parts = parseCSVLine(line);
        if (!parts || parts.length < 5) return null;
        
        const Model = parts[0];
        const Type = parts[1];
        const FormFactor = parts[2];
        const Sensitivity = parts[3];
        const Taps = parts[4];
        const MaxPower = parts[5];
        const ProgramPower = parts[6];
        const RespMin = parts[7];
        const RespMax = parts[8];
        const RangeMin = parts[9];
        const RangeMax = parts[10];
        const H = parts[11];
        const V = parts[12];
        
        const beam = parseFloat(H) || 110;
        const vBeam = parseFloat(V) || beam * 0.7;
        let f1k = beam;
        let f2k = beam * 0.9;
        let f4k = vBeam;
        let URL = '';
        let ProBands = '';

        if (parts.length === 15) {
            URL = parts[13];
            ProBands = parts[14];
        } else if (parts.length >= 18) {
            f1k = parseFloat(parts[13]) || beam;
            f2k = parseFloat(parts[14]) || beam * 0.9;
            f4k = parseFloat(parts[15]) || beam * 0.7;
            URL = parts[16] || '';
            ProBands = parts[17] || '';
        } else {
            URL = parts[13] || '';
            ProBands = parts[14] || '';
        }

        const Specs = (ProBands || '').split(';').filter(b => b.includes('-')).map(b => {
            const [start, end, di, sens] = b.split('-').map(Number);
            return { start, end, di, sens };
        });

        return {
            Model, Type: Type || 'full-range', FormFactor: FormFactor || 'ceiling',
            Sensitivity: parseFloat(Sensitivity), Taps, 
            MaxPower: parseFloat(MaxPower) || 0,
            ProgramPower: parseFloat(ProgramPower) || 0,
            FreqResponse: { min: parseInt(RespMin) || 80, max: parseInt(RespMax) || 16000 },
            FreqRange: { min: parseInt(RangeMin) || 60, max: parseInt(RangeMax) || 20000 },
            Profiles: { broadband: beam, f1k: f1k, f2k: f2k, f4k: f4k },
            H_Beam: parseFloat(H), V_Beam: parseFloat(V),
            Specs, url: URL
        };
    }).filter(Boolean);
};
