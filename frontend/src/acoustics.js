import { effectiveEarHeight, effectiveMountHeight } from './utils/mountHeight.js';
import { getSpeakerPower } from './utils/speakerPower.js';

export const Acoustics = {
    /**
     * Calculate SPL for a single speaker point.
     * Based on Inverse Square Law and Parabolic Directivity Model.
     */
    calculateSPL: (sensitivity, power, distance, angle, coverage) => {
        const p = parseFloat(power) || 0;
        if (p <= 0) return -Infinity;
        
        const s = parseFloat(sensitivity) || 0;
        const d = parseFloat(distance) || 0.1;
        const a = parseFloat(angle) || 0;
        const c = parseFloat(coverage) || 110;

        // 1. Fundamental Inverse Square Law & Power Gain
        // SPL = Sens + 10*log10(Watts) - 20*log10(Distance)
        let spl = s + 10 * Math.log10(p) - 20 * Math.log10(Math.max(0.1, d));

        // 2. Directivity Attenuation (Professional Parabolic Model)
        const halfCoverage = c / 2;
        const offAxisLoss = Math.max(-30, -6.0 * Math.pow(a / halfCoverage, 2));
        
        return spl + offAxisLoss;
    },

    /**
     * Get off-axis angle between speaker axis and listener point.
     */
    getAngle: (sx, sy, px, py, h, ear) => {
        const zh = parseFloat(h) || 0;
        const ze = parseFloat(ear) || 0;
        const dz = zh - ze;
        const dr = Math.sqrt(Math.pow(px - sx, 2) + Math.pow(py - sy, 2));
        return Math.atan2(dr, dz) * 180 / Math.PI;
    },

    /**
     * Find specific band data (DI/Sens) from speaker model.
     */
    getSpec: (m, freqLabel) => {
        if (!m || !m.Specs || m.Specs.length === 0) return null;
        if (freqLabel === 'broadband') return m.Specs.find(s => s.isBroadband) || m.Specs[0];
        
        const freqVal = parseInt(freqLabel.replace('f', '').replace('k', '000'));
        return m.Specs.find(s => freqVal >= s.start && freqVal <= s.end) || m.Specs.find(s => s.isBroadband) || m.Specs[0];
    },

    /**
     * 天井型(円対称)スピーカーの実効ビーム角。Specs に DI があればそれから導出し、
     * 無ければ Profiles の値を使う。計算とキャンバスのカバレッジ円で共通利用する。
     */
    getCeilingBeam: (m, freq = 'broadband') => {
        const profileBeam = (m && m.Profiles && m.Profiles[freq || 'broadband']) || 110;
        const spec = Acoustics.getSpec(m, freq || 'broadband');
        if (spec && spec.di) {
            const targetQ = Math.pow(10, spec.di / 10);
            const cosArg = Math.max(-1, Math.min(1, 1 - 2 / Math.max(1, targetQ)));
            return Math.max(10, Math.min(360, 2 * Math.acos(cosArg) * 180 / Math.PI));
        }
        return profileBeam;
    },

    // フルレンジに戻したときに角度を復元できるよう、サブウーファーの 180 度は計算時だけ適用する。
    getBoxBeam: (m, freq = 'broadband') => {
        const isSubwoofer = m.Type === 'subwoofer';
        const bbBeam = isSubwoofer ? 180 : (m.Profiles?.broadband || 110);
        const freqBeam = isSubwoofer ? 180 : (m.Profiles?.[freq || 'broadband'] || bbBeam);
        const nominalH = isSubwoofer ? 180 : (m.H_Beam || bbBeam);
        const nominalV = isSubwoofer ? 180 : (m.V_Beam || bbBeam);
        let ratio = freqBeam / bbBeam;

        const spec = Acoustics.getSpec(m, freq);
        if (spec && spec.di) {
            const nominalQ = (nominalH > 0 && nominalV > 0) ? Math.max(1, 32400 / (nominalH * nominalV)) : 1;
            const targetQ = Math.pow(10, spec.di / 10);
            const rawRatio = Math.sqrt(nominalQ / targetQ);
            ratio *= Math.max(0.3, Math.min(2.0, rawRatio));
        }

        return { hBeam: nominalH * ratio, vBeam: nominalV * ratio };
    },

    /**
     * 受音面で「軸上(直下)より 6dB 落ち」となる円の半径(m)。Yamaha CISSCA のカバーエリアの定義と同じ。
     * 数値反復法により (距離減衰) + (指向性減衰) = 6dB となる角度を求め、throwHeight(取付高-耳高) を掛ける。
     * 距離減衰を含むため、公称指向角(軸上-6dB)より狭くなる(Yamaha は公称の約0.7〜0.8倍と述べている)。
     * Math.PI / 2.1 (約85.7度) でクランプし、tan(90度)=無限大 による計算破綻を防ぐ。
     */
    getCoverageRadius: (beamDeg, throwHeight) => {
        const halfCovRad = Math.max(0.01, (beamDeg / 2) * Math.PI / 180);
        let lo = 0, hi = Math.PI / 2.1;
        for (let i = 0; i < 20; i++) {
            const mid = (lo + hi) / 2;
            const distLoss = 20 * Math.log10(1 / Math.cos(mid));
            const dirLoss = 6.0 * Math.pow(mid / halfCovRad, 2);
            if (distLoss + dirLoss < 6) lo = mid; else hi = mid;
        }
        const k = Math.max(0, (lo + hi) / 2);
        return Math.max(0, throwHeight) * Math.tan(k);
    },

    /**
     * Main simulation engine: Calculate one speaker's contribution to a point.
     */
    getContribution: (s, m, x, y, zh, ear, freq = 'broadband') => {
        if (!m || s.enabled === false) return -Infinity;

        // 1. Dynamic Frequency Filtering (Roll-off calculation based on Spec Sheet)
        const freqMap = { 'f1k': 1000, 'f2k': 2000, 'f4k': 4000 };
        const targetHz = freqMap[freq];
        let bandGain = 0;

        if (targetHz && m.FreqResponse && m.FreqRange) {
            const res = m.FreqResponse;
            const ran = m.FreqRange;

            if (targetHz > res.max) {
                const octaves = Math.log2(ran.max / res.max);
                const slope = octaves > 0 ? (7 / octaves) : 24; 
                bandGain = -3 - (Math.log2(targetHz / res.max) * slope);
            } else if (targetHz < res.min) {
                // Keep low-frequency roll-off conservative and realistic with a strict 24 dB/oct slope (4th-order filter approximation)
                const slope = 24;
                bandGain = -3 - (Math.log2(res.min / targetHz) * slope);
            }
        }

        // 2. Pro-Spec Selection (DI and Sensitivity Offset)
        const spec = Acoustics.getSpec(m, freq);
        const isBox = m.FormFactor === 'box';
        const { power: pwr } = getSpeakerPower(s, m);
        if (pwr <= 0) return -Infinity;

        const baseSens = m.Sensitivity + (spec ? (spec.sens || 0) : 0) + bandGain;

        // 3. Distance and Directivity Calculation
        const sz = effectiveMountHeight(s.z, zh);
        const ze = effectiveEarHeight(ear);
        const dx = x - s.x;
        const dy = y - s.y;
        const dz = sz - ze;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        
        let angle = 0;
        let beam;

        if (isBox) {
            const ax = s.tx - s.x; const ay = s.ty - s.y; const az = ze - sz;
            const magA = Math.sqrt(ax*ax + ay*ay + az*az);
            const lx = x - s.x; const ly = y - s.y; const lz = ze - sz;
            const magL = Math.sqrt(lx*lx + ly*ly + lz*lz);

            if (magA > 0 && magL > 0) {
                // 3D Direction vectors
                const fx = ax / magA; const fy = ay / magA; const fz = az / magA;
                const rx = lx / magL; const ry = ly / magL; const rz = lz / magL;

                // Total angle from front axis
                const dot = fx*rx + fy*ry + fz*rz;
                angle = Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI;

                // Determine Left (horizontal local axis) in XY plane (perpendicular to Front)
                const magFrontXY = Math.sqrt(fx*fx + fy*fy);
                let lx_local = 0, ly_local = 0, lz_local = 0;
                if (magFrontXY > 0.001) {
                    lx_local = -fy / magFrontXY;
                    ly_local = fx / magFrontXY;
                } else {
                    // Facing straight down/up, default to X axis as horizontal
                    lx_local = 1;
                }

                // Up (vertical local axis) = Left x Front
                const ux = ly_local * fz - lz_local * fy;
                const uy = lz_local * fx - lx_local * fz;
                const uz = lx_local * fy - ly_local * fx;

                // Project listener vector onto local axes
                const d_front = fx*rx + fy*ry + fz*rz;
                const d_left = lx_local*rx + ly_local*ry + lz_local*rz;
                const d_up = ux*rx + uy*ry + uz*rz;

                // Decompose off-axis angles
                const theta_h = Math.atan2(Math.abs(d_left), Math.max(0.001, d_front)) * 180 / Math.PI;
                const theta_v = Math.atan2(Math.abs(d_up), Math.max(0.001, d_front)) * 180 / Math.PI;

                // Hard cutoff: assumes ideal rear rejection
                if (angle >= 90) return -Infinity;

                const { hBeam, vBeam } = Acoustics.getBoxBeam(m, freq);
                // Apply separate horizontal & vertical parabolic directivity loss
                const lossH = -6.0 * Math.pow(theta_h / (hBeam / 2), 2);
                const lossV = -6.0 * Math.pow(theta_v / (vBeam / 2), 2);
                const offAxisLoss = Math.max(-30, lossH + lossV);

                const spl = baseSens + 10 * Math.log10(pwr) - 20 * Math.log10(Math.max(0.1, dist)) + offAxisLoss;
                return spl;
            }
            // 受聴点が音源位置と一致(方向が定義できない): 軸上・距離下限 0.1m として扱う
            if (magA > 0 && magL === 0) {
                return baseSens + 10 * Math.log10(pwr) - 20 * Math.log10(0.1);
            }
            return -Infinity;
        } else {
            angle = Acoustics.getAngle(s.x, s.y, x, y, sz, ze);
            beam = Acoustics.getCeilingBeam(m, freq);
        }

        // Hard cutoff: assumes ideal rear rejection (conservative safety margin)
        if (angle >= 90) return -Infinity;
        const spl = Acoustics.calculateSPL(baseSens, pwr, dist, angle, beam);
        return spl;
    },

    /**
     * Sum multiple sound sources (Energy Addition).
     */
    sumSPL: (spls) => {
        const validSpls = spls.filter(s => isFinite(s));
        if (validSpls.length === 0) return -Infinity;
        const sum = validSpls.reduce((acc, s) => acc + Math.pow(10, s / 10), 0);
        return 10 * Math.log10(sum);
    },

    /**
     * Check if a point (x, y) is inside a polygon defined by vertices using ray-casting.
     */
    isPointInPolygon: (x, y, vertices) => {
        if (!vertices) return false;
        let inside = false;
        for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
            const xi = vertices[i].x, yi = vertices[i].y;
            const xj = vertices[j].x, yj = vertices[j].y;
            const intersect = ((yi > y) !== (yj > y)) &&
                (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
            if (intersect) inside = !inside;
        }
        return inside;
    },

    // 重なる場合は、配列で先に現れるゾーンを使う。
    findZoneAt: (x, y, zones) => zones.find(z => Acoustics.isPointInPolygon(x, y, z.vertices)),

    getSpeakerZone: (speaker, zones) => Acoustics.findZoneAt(speaker.x, speaker.y, zones) || zones[0],

    /**
     * Get the bounding box of a polygon defined by vertices.
     */
    getBoundingBox: (vertices) => {
        if (!vertices || vertices.length === 0) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
        // 頂点を引数に展開すると、数が極端に多いファイルで関数呼び出しの上限を超えるため、順に比べる
        const bb = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
        for (const v of vertices) {
            bb.minX = Math.min(bb.minX, v.x);
            bb.minY = Math.min(bb.minY, v.y);
            bb.maxX = Math.max(bb.maxX, v.x);
            bb.maxY = Math.max(bb.maxY, v.y);
        }
        return bb;
    },

    /**
     * Check if two line segments (p1-q1 and p2-q2) intersect.
     */
    intersect: (p1, q1, p2, q2) => {
        const crossProduct = (a, b, c) => (c.y - a.y) * (b.x - a.x) - (c.x - a.x) * (b.y - a.y);
        const cp1 = crossProduct(p1, q1, p2);
        const cp2 = crossProduct(p1, q1, q2);
        const cp3 = crossProduct(p2, q2, p1);
        const cp4 = crossProduct(p2, q2, q1);

        // Strict intersection (ignores touching endpoints to prevent false positives at vertices)
        if (((cp1 > 0 && cp2 < 0) || (cp1 < 0 && cp2 > 0)) && 
            ((cp3 > 0 && cp4 < 0) || (cp3 < 0 && cp4 > 0))) {
            return true;
        }
        return false;
    },

    /**
     * Check if there is a clear line of sight between speaker and target point.
     */
    hasLineOfSight: (sx, sy, px, py, vertices) => {
        if (!vertices || vertices.length < 3) return true;
        const p1 = { x: sx, y: sy };
        const q1 = { x: px, y: py };
        
        for (let i = 0; i < vertices.length; i++) {
            const p2 = vertices[i];
            const q2 = vertices[(i + 1) % vertices.length];
            if (Acoustics.intersect(p1, q1, p2, q2)) {
                return false; // Blocked by wall
            }
        }
        return true; // Clear path
    }
};
export default Acoustics;
