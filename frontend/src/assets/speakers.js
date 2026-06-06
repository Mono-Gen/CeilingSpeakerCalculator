/**
 * Default Speaker Library (Standard Lineup)
 */
export const SPEAKERS_LIB = [
    {
        Model: "Ceiling SP 1",
        Type: "full-range",
        FormFactor: "ceiling",
        Sensitivity: 86,
        Taps: "8,4,2,1",
        MaxPower: 15,
        ProgramPower: 30,
        FreqResponse: { min: 80, max: 16000 },
        FreqRange: { min: 60, max: 20000 },
        Profiles: { broadband: 150, f1k: 150, f2k: 135, f4k: 112 },
        H_Beam: 150,
        V_Beam: 150,
        Specs: [],
        url: ""
    },
    {
        Model: "Ceiling Sub 1",
        Type: "subwoofer",
        FormFactor: "ceiling",
        Sensitivity: 89,
        Taps: "80,40,20,10",
        MaxPower: 100,
        ProgramPower: 200,
        FreqResponse: { min: 42, max: 180 },
        FreqRange: { min: 32, max: 300 },
        Profiles: { broadband: 180, f1k: 180, f2k: 180, f4k: 180 },
        H_Beam: 180,
        V_Beam: 180,
        Specs: [
            { start: 32, end: 300, di: 3, sens: 0 }
        ],
        url: ""
    },
    {
        Model: "Surface SP 1",
        Type: "full-range",
        FormFactor: "box",
        Sensitivity: 90,
        Taps: "30,15,7.5,3.7",
        MaxPower: 100,
        ProgramPower: 200,
        FreqResponse: { min: 80, max: 16000 },
        FreqRange: { min: 60, max: 20000 },
        Profiles: { broadband: 100, f1k: 100, f2k: 90, f4k: 80 },
        H_Beam: 100,
        V_Beam: 80,
        Specs: [
            { start: 1000, end: 16000, di: 7.6, sens: 0 }
        ],
        url: ""
    }
];
