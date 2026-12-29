export namespace main {
	
	export class FreqBounds {
	    min: number;
	    max: number;
	
	    static createFrom(source: any = {}) {
	        return new FreqBounds(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.min = source["min"];
	        this.max = source["max"];
	    }
	}
	export class SaveResult {
	    path: string;
	    blueprintUrl: string;
	    warning: string;
	
	    static createFrom(source: any = {}) {
	        return new SaveResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.blueprintUrl = source["blueprintUrl"];
	        this.warning = source["warning"];
	    }
	}
	export class SpecBand {
	    start: number;
	    end: number;
	    di: number;
	    sens: number;
	
	    static createFrom(source: any = {}) {
	        return new SpecBand(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.start = source["start"];
	        this.end = source["end"];
	        this.di = source["di"];
	        this.sens = source["sens"];
	    }
	}
	export class Speaker {
	    Model: string;
	    Type: string;
	    FormFactor: string;
	    Sensitivity: number;
	    Taps?: string;
	    MaxPower: number;
	    ProgramPower: number;
	    FreqResponse: FreqBounds;
	    FreqRange: FreqBounds;
	    Profiles: Record<string, number>;
	    H_Beam: number;
	    V_Beam: number;
	    Specs: SpecBand[];
	    url: string;
	
	    static createFrom(source: any = {}) {
	        return new Speaker(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Model = source["Model"];
	        this.Type = source["Type"];
	        this.FormFactor = source["FormFactor"];
	        this.Sensitivity = source["Sensitivity"];
	        this.Taps = source["Taps"];
	        this.MaxPower = source["MaxPower"];
	        this.ProgramPower = source["ProgramPower"];
	        this.FreqResponse = this.convertValues(source["FreqResponse"], FreqBounds);
	        this.FreqRange = this.convertValues(source["FreqRange"], FreqBounds);
	        this.Profiles = source["Profiles"];
	        this.H_Beam = source["H_Beam"];
	        this.V_Beam = source["V_Beam"];
	        this.Specs = this.convertValues(source["Specs"], SpecBand);
	        this.url = source["url"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

