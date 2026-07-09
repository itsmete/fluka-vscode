/**
 * Curated FLUKA card constraints, authored from a close reading of
 * `FLUKA_Manual.txt` (section 7.22). This is the single, typed source of truth;
 * `scripts/generateConstraints.ts` serialises it to the shipped
 * `resources/fluka-constraints.json`, which the diagnostics provider loads at
 * runtime.
 *
 * Coverage is deliberately conservative: only rules the manual states
 * unambiguously are encoded, so the validator never flags a valid input. In
 * particular:
 *  - "not used" WHAT fields are omitted (real inputs commonly pad them with 0.0);
 *  - a field whose meaning flips between >0 and <0 carries no sign restriction;
 *  - numeric fields that also accept a name in name-based input use `allowName`;
 *  - an `allowed` SDUM set is given only when the manual lists a *closed* set,
 *    and was verified complete against the manual (an incomplete list would
 *    reject valid options);
 *  - a bare `type: "real"/"integer"` (no other key) exists only on fields that
 *    are always numeric (coordinates, energies, units, …); it catches a name
 *    typed into a numeric column.
 *
 * The schema is open-ended — new cards and per-field keys can be added over time
 * without engine changes. Each entry cites the manual behaviour it encodes.
 */
import { CardConstraint, FieldConstraint } from '../providers/flukaConstraints';

/** SDUM options of the DEFAULTS card (manual 7.22.13), in their ≤8-column form. */
const DEFAULTS_OPTIONS = [
  'PRECISIO',
  'CALORIME',
  'EM-CASCA',
  'EET/TRAN',
  'ICARUS',
  'HADROTHE',
  'NEUTRONS',
  'NEW-DEFA',
  'SHIELDIN',
  'DAMAGE'
] as const;

/** SDUM options of the GEOBEGIN card (manual 7.22.32). */
const GEOBEGIN_FORMATS = ['COMBINAT', 'COMBNAME', 'FLUGG'] as const;

/** SDUM options of BEAMPOSit (manual 7.22.6); blank is also valid and is not enumerated. */
const BEAMPOS_MODES = ['NEGATIVE', 'SPHE-VOL', 'CYLI-VOL', 'CART-VOL', 'FLOOD'] as const;

/** SDUM options of EMFCUT (manual 7.22.24); blank is also valid. */
const EMFCUT_OPTIONS = ['PROD-CUT', 'PROMPT', 'DELAYED', 'ELPO-THR', 'ANNH-THR', 'PHOT-THR', 'PHO2-THR'] as const;

/** SDUM options of MULSOPT (manual 7.22.49); blank (per-material mode) is also valid. */
const MULSOPT_OPTIONS = ['GLOBAL', 'GLOBEMF', 'GLOBHAD', 'FANO-ON', 'FANO-OFF', 'MLSH-ON', 'MLSH-OFF'] as const;

/** SDUM processes selected by the PHYSICS card (manual 7.22.59). */
const PHYSICS_OPTIONS = [
  'CHARMDEC',
  'COALESCE',
  'DECAYS',
  'DPMTHRES',
  'EM-DISSO',
  'EVAPORAT',
  'IONBRPAI',
  'IONSPLIT',
  'LIMITS',
  'LOWDEU',
  'NEUTRINO',
  'PEATHRES',
  'QMDTHRES',
  'RQMDFLAG'
] as const;

/** Estimator types selectable as the SDUM of DCYSCORE (manual 7.22.11). */
const ESTIMATOR_TYPES = ['EVENTBIN', 'RESNUCLE', 'USRBDX', 'USRBIN', 'USRCOLL', 'USRTRACK', 'USRYIELD'] as const;

/** Fortran open-status keywords accepted as the SDUM of OPEN (manual 7.22.53). */
const OPEN_MODES = ['NEW', 'OLD', 'UNKNOWN', 'SCRATCH', 'READONLY'] as const;

/** SDUM options of BIASING (manual 7.22.7); blank is also valid. */
const BIASING_OPTIONS = ['PRINT', 'NOPRINT', 'USER', 'NOUSER', 'RRPRONLY', 'PRIMARY', 'NOPRIMAR'] as const;

/** SDUM options of LAM-BIAS (manual 7.22.39); blank selects decay + inelastic biasing. */
const LAMBIAS_OPTIONS = ['DCDRBIAS', 'DCY-DIRE', 'GDECAY', 'DECPRI', 'DECALL', 'INEPRI', 'INEALL'] as const;

/** SDUM options of WW-THRES (manual 7.22.98); blank defaults to PRIMARY. */
const WWTHRES_OPTIONS = ['PRIMARY', 'NOPRIMAR'] as const;

/** SDUM options of PHOTONUC (manual 7.22.58); blank selects photonuclear interactions. */
const PHOTONUC_OPTIONS = ['ELECTNUC', 'MUMUPAIR', 'MUMUPRIM'] as const;

/** Estimator type *names* selectable as WHAT(1) of AUXSCORE (manual 7.22.3); numeric 1-6 also valid. */
const AUXSCORE_ESTIMATORS = ['USRBDX', 'USRBIN', 'EVENTBIN', 'USRTRACK', 'USRCOLL', 'USRYIELD', 'RESNUCLE'] as const;

/** Estimator type *codes* selectable as WHAT(1) of AUXSCORE (manual 7.22.3): 1=USRBDX … 6=RESNUCLEi. */
const AUXSCORE_CODES = [1, 2, 3, 4, 5, 6] as const;

/** USRBIN WHAT(1): all valid binning-type codes — 0-9 point-wise, 10-19 track-length (manual 7.22.89). */
const USRBIN_BINNINGS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19] as const;

/**
 * USRBIN WHAT(2) quantities valid ONLY with point-wise binning (WHAT(1) < 10);
 * forbidden with track-length binning (manual 7.22.89, lines ~21359-21364).
 */
const USRBIN_POINTWISE_ONLY = [
  'FISSIONS', 'HE-FISS', 'LE-FISS', 'NEU-BALA', 'X-MOMENT', 'Y-MOMENT', 'Z-MOMENT', 'ACTIVITY', 'ACTOMASS', 'NET-CHRG'
] as const;

/**
 * USRBIN WHAT(2) quantities valid ONLY with track-length binning (WHAT(1) ≥ 10);
 * forbidden with point-wise binning (manual 7.22.89, lines ~21281-21284).
 */
const USRBIN_TRACK_ONLY = ['SI1MEVNE', 'HADGT20M', 'HEHAD-EQ', 'DOSE-EQ', 'THNEU-EQ'] as const;

/** A shared shape: a numeric output-unit field (always numeric, dual-signed → no sign rule). */
const OUTPUT_UNIT: FieldConstraint = { id: 'WHAT(3)', type: 'real' };

/** Builds plain-numeric field constraints for a contiguous WHAT range [from, to]. */
function reals(from: number, to: number): FieldConstraint[] {
  const fields: FieldConstraint[] = [];
  for (let i = from; i <= to; i++) {
    fields.push({ id: `WHAT(${i})`, type: 'real' });
  }
  return fields;
}

/**
 * A field that names a pre-defined material (or gives its index). The `values`
 * key is advisory — it only drives completion and never rejects a user-defined
 * material name.
 */
function materialField(index: number): FieldConstraint {
  return { id: `WHAT(${index})`, type: 'real', allowName: true, values: ['material'] };
}

/** A field that names a transportable particle (or gives its code), manual 5.1. */
function particleField(index: number): FieldConstraint {
  return { id: `WHAT(${index})`, type: 'real', allowName: true, values: ['particle'] };
}

/**
 * A scoring field that names either a particle or a generalised particle
 * (a scored quantity such as ENERGY or DOSE-EQ), manual 5.1.
 */
function scoredField(index: number): FieldConstraint {
  return { id: `WHAT(${index})`, type: 'real', allowName: true, values: ['particle', 'scoring'] };
}

/**
 * A DISCARD slot: a particle, or one of the particle *families* — DISCARD handles
 * only generalised codes 201-207, 209 and 212-218 (manual 7.22.17 Note 6, line
 * 9192), not the scored quantities, so the full `scoring` set is not offered.
 */
function discardField(index: number): FieldConstraint {
  return { id: `WHAT(${index})`, type: 'real', allowName: true, values: ['particle', 'family'] };
}

/**
 * The closed set of valid USRBDX WHAT(1) codes (manual 7.22.88): the composite
 * `i1 + i2*10 + i3*100` with `i1 ∈ {1,-1,2,-2}` (binning), `i2 ∈ {0,1}` (one/two
 * way) and `i3 ∈ {0,1}` (current/fluence). Generated from the formula so the set
 * is self-documenting and exhaustive (16 values).
 */
function usrbdxCodes(): number[] {
  const codes: number[] = [];
  for (const i3 of [0, 1]) {
    for (const i2 of [0, 1]) {
      for (const i1 of [1, -1, 2, -2]) {
        codes.push(i1 + i2 * 10 + i3 * 100);
      }
    }
  }
  return codes;
}

/** Valid USRBDX WHAT(1) binning codes (see {@link usrbdxCodes}). */
const USRBDX_CODES = usrbdxCodes();

/** Builds `ignored` field constraints for the given WHAT indices (unused in a mode). */
function ignoredFields(...indices: number[]): FieldConstraint[] {
  return indices.map((i) => ({ id: `WHAT(${i})`, ignored: true }));
}

/**
 * The curated card constraints. Grouped by area; ordered roughly by how common
 * each card is.
 */
export const FLUKA_CONSTRAINTS: readonly CardConstraint[] = [
  // ----- Beam & source -----------------------------------------------------
  {
    // BEAM (7.22.4): WHAT(1) imperatively required (>0 momentum / <0 energy);
    // must be present and non-zero. SDUM is the beam particle name.
    name: 'BEAM',
    fields: [
      { id: 'WHAT(1)', type: 'real', required: true, sign: 'non-zero' },
      { id: 'SDUM', type: 'name', values: ['particle'] }
    ]
  },
  {
    // BEAMPOSit (7.22.6): WHAT(1-5) are coordinates/cosines/radii (numeric, sign
    // depends on SDUM mode → no sign rule); SDUM selects the source shape. Each
    // mode reads a different subset of the WHATs; the rest are silently ignored by
    // FLUKA, so a value placed there gets an informational hint (manual lines
    // 6695/6738/6792/6886). CART-VOL uses all six, so it has no variant. The
    // common 7-character spelling BEAMPOS resolves here via the card-name alias
    // map in flukaAnalysis.ts (canonicalCardName).
    name: 'BEAMPOSI',
    fields: [...reals(1, 5), { id: 'SDUM', type: 'name', allowed: BEAMPOS_MODES }],
    variants: [
      { when: { field: 'SDUM', blank: true }, label: 'beam spot (blank)', fields: ignoredFields(6) },
      { when: { field: 'SDUM', equals: ['NEGATIVE'] }, label: 'beam spot (NEGATIVE)', fields: ignoredFields(6) },
      { when: { field: 'SDUM', equals: ['SPHE-VOL'] }, label: 'spherical-volume source', fields: ignoredFields(3, 4, 5, 6) },
      { when: { field: 'SDUM', equals: ['CYLI-VOL'] }, label: 'cylindrical-volume source', fields: ignoredFields(5, 6) },
      { when: { field: 'SDUM', equals: ['FLOOD'] }, label: 'flood source', fields: ignoredFields(2, 3, 4, 5, 6) }
    ]
  },
  {
    // BEAMAXES (7.22.5): WHAT(1-6) are direction cosines (numeric, any sign).
    name: 'BEAMAXES',
    fields: reals(1, 6)
  },
  {
    // POLARIZAti (7.22.61): WHAT(1-6) are polarisation cosines/flags (numeric).
    name: 'POLARIZA',
    fields: reals(1, 6)
  },

  // ----- Materials & geometry ---------------------------------------------
  {
    // MATERIAL (7.22.46): WHAT(1) atomic number Z (0 when coupled to COMPOUND);
    // WHAT(3) density g/cm^3 (> 0); WHAT(4) material index (> 0); WHAT(6) mass
    // number (≥ 0). SDUM is the material name.
    name: 'MATERIAL',
    fields: [
      { id: 'WHAT(1)', type: 'integer', sign: 'non-negative' },
      { id: 'WHAT(3)', type: 'real', sign: 'positive' },
      { id: 'WHAT(4)', type: 'integer', sign: 'positive' },
      // WHAT(5): alternate material for ionisation processes (manual line 13871).
      materialField(5),
      { id: 'WHAT(6)', type: 'integer', sign: 'non-negative' },
      // SDUM *defines* a new material name, so no predefined names are suggested.
      { id: 'SDUM', type: 'name' }
    ]
  },
  {
    // COMPOUND (7.22.8): must accompany a MATERIAL card of the same name;
    // WHAT(1/3/5) are content values (numeric, dual sign → no sign rule).
    name: 'COMPOUND',
    pairsWith: 'MATERIAL',
    fields: [
      // (content, material) pairs: WHAT(1/3/5) are contents, WHAT(2/4/6) name the
      // component material (manual lines 7283/7307/7308). SDUM defines the
      // compound's own name, so no predefined names are suggested there.
      { id: 'WHAT(1)', type: 'real' },
      materialField(2),
      { id: 'WHAT(3)', type: 'real' },
      materialField(4),
      { id: 'WHAT(5)', type: 'real' },
      materialField(6)
    ]
  },
  {
    // LOW-MAT (7.22.42): WHAT(1) FLUKA material by number or name (no default);
    // WHAT(2-4) low-energy library identifiers (integers).
    name: 'LOW-MAT',
    fields: [
      { id: 'WHAT(1)', type: 'real', allowName: true, required: true, values: ['material'] },
      { id: 'WHAT(2)', type: 'integer' },
      { id: 'WHAT(3)', type: 'integer' },
      { id: 'WHAT(4)', type: 'integer' }
    ]
  },
  {
    // ASSIGNMAt (7.22.1): material and region given by index or name. Both
    // WHAT(1) (material, default 1.0=BLCKHOLE) and WHAT(2) (lower region, default
    // 2.0) have documented defaults, so neither is marked required.
    name: 'ASSIGNMA',
    fields: [
      materialField(1),
      // WHAT(2-3) are a region range: user-defined names, nothing to suggest.
      { id: 'WHAT(2)', type: 'real', allowName: true },
      { id: 'WHAT(3)', type: 'real', allowName: true },
      // WHAT(4) is the step length in assigning indices (manual line 5442) — numeric.
      { id: 'WHAT(4)', type: 'real' },
      // WHAT(6): alternate material for decay-product transport (manual line 5493).
      materialField(6)
    ]
  },
  {
    // ROT-DEFIni (7.22.67): WHAT(1) encodes the transformation index (integer).
    // Rotation angles (WHAT(2-3)) are left unconstrained (sign/wrap conventions).
    name: 'ROT-DEFI',
    fields: [{ id: 'WHAT(1)', type: 'integer' }]
  },
  {
    // STEPSIZE (7.22.77): WHAT(1-2) are step sizes in cm (numeric, WHAT(1) dual
    // sign → no sign rule); WHAT(3-4) region range left to name-based input.
    name: 'STEPSIZE',
    fields: [
      { id: 'WHAT(1)', type: 'real' },
      { id: 'WHAT(2)', type: 'real' }
    ]
  },
  {
    // LATTICE (8.2.10): WHAT(1) container region is always given (and may be a
    // name). WHAT(4) is the lattice cell identifier, but the manual's Example 2
    // identifies the cell via the SDUM transformation and leaves WHAT(4) blank,
    // so it is not marked required.
    name: 'LATTICE',
    fields: [
      { id: 'WHAT(1)', type: 'real', allowName: true, required: true },
      { id: 'WHAT(4)', type: 'real', allowName: true }
    ]
  },
  {
    // GEOBEGIN (7.22.32): WHAT(2) absolute accuracy (numeric; 0 = use the default
    // 0.0001, which is what the manual's own examples and Flair-generated input
    // write, so no sign rule); SDUM selects the geometry format. Must be paired
    // with a GEOEND card.
    name: 'GEOBEGIN',
    singleton: true,
    pairsWith: 'GEOEND',
    fields: [
      { id: 'WHAT(2)', type: 'real' },
      { id: 'SDUM', type: 'name', allowed: GEOBEGIN_FORMATS }
    ]
  },
  {
    // GEOEND (7.22.33): closes the geometry; must be paired with GEOBEGIN.
    name: 'GEOEND',
    singleton: true,
    pairsWith: 'GEOBEGIN'
  },

  // ----- Fields ------------------------------------------------------------
  {
    // MGNFIELD (7.22.50): WHAT(1-6) numeric. Mode-dependent on SDUM: with a BLANK
    // SDUM (uniform field) WHAT(1-3) are a max tracking angle, a boundary-step
    // accuracy and a min step — none may be negative; WHAT(4-6) are Bx,By,Bz (any
    // sign, 0 = use MAGFLD routine). With a non-blank transformation-name SDUM the
    // same columns become a signed field strength / index / flag, so the sign rule
    // must NOT apply — hence it lives in a blank-SDUM variant. (Manual lines
    // 14482-14582; 0 is allowed as "use default", so the rule is non-negative.)
    name: 'MGNFIELD',
    fields: reals(1, 6),
    variants: [
      {
        when: { field: 'SDUM', blank: true },
        label: 'uniform field (blank SDUM)',
        fields: [
          { id: 'WHAT(1)', type: 'real', sign: 'non-negative' },
          { id: 'WHAT(2)', type: 'real', sign: 'non-negative' },
          { id: 'WHAT(3)', type: 'real', sign: 'non-negative' }
        ]
      }
    ]
  },

  // ----- Physics & transport ----------------------------------------------
  {
    // DEFAULTS (7.22.13): WHAT(1-6) not used; SDUM must be one of the listed
    // option sets and must not be left blank.
    name: 'DEFAULTS',
    singleton: true,
    fields: [{ id: 'SDUM', type: 'name', required: true, allowed: DEFAULTS_OPTIONS }]
  },
  {
    // PHYSICS (7.22.59): the SDUM selects which physics process the card
    // configures; it is mandatory and drawn from a closed set.
    name: 'PHYSICS',
    fields: [{ id: 'SDUM', type: 'name', required: true, allowed: PHYSICS_OPTIONS }]
  },
  {
    // EMFCUT (7.22.21): WHAT(1-3,6) numeric thresholds/steps; SDUM (blank or a
    // listed keyword) selects the cut variant. WHAT(4-5) are a MATERIAL range only
    // with SDUM = PROD-CUT (manual 9836/9848); in the other modes they are a
    // user-defined region range (9925/9935), so no names are suggested there.
    name: 'EMFCUT',
    fields: [...reals(1, 3), { id: 'WHAT(6)', type: 'real' }, { id: 'SDUM', type: 'name', allowed: EMFCUT_OPTIONS }],
    variants: [
      {
        when: { field: 'SDUM', equals: ['PROD-CUT'] },
        label: 'production cuts',
        fields: [materialField(4), materialField(5)]
      }
    ]
  },
  {
    // DELTARAY (7.22.14): WHAT(1-3,6) numeric; WHAT(4-5) a material range (manual
    // lines 8539/8549); SDUM = PRINT/NOPRINT (or blank).
    name: 'DELTARAY',
    fields: [
      ...reals(1, 3),
      materialField(4),
      materialField(5),
      { id: 'WHAT(6)', type: 'real' },
      { id: 'SDUM', type: 'name', allowed: ['PRINT', 'NOPRINT'] }
    ]
  },
  {
    // PART-THRes (7.22.57): WHAT(1) cutoff (dual sign → no sign rule); WHAT(2-3)
    // the particle range the cutoff applies to (manual lines 16315/16324).
    name: 'PART-THR',
    fields: [{ id: 'WHAT(1)', type: 'real' }, particleField(2), particleField(3)]
  },
  {
    // THRESHOLd (7.22.82): WHAT(3-4,6) numeric threshold energies.
    name: 'THRESHOL',
    fields: [
      { id: 'WHAT(3)', type: 'real' },
      { id: 'WHAT(4)', type: 'real' },
      { id: 'WHAT(6)', type: 'real' }
    ]
  },
  {
    // TIME-CUT (7.22.83): WHAT(1-2) numeric transport-time cutoffs; WHAT(4-5) the
    // particle range they apply to (manual lines 20362/20372). WHAT(3) is
    // documented as a material but "not implemented at present", so it is left alone.
    name: 'TIME-CUT',
    fields: [
      { id: 'WHAT(1)', type: 'real' },
      { id: 'WHAT(2)', type: 'real' },
      particleField(4),
      particleField(5)
    ]
  },
  {
    // MULSOPT (7.22.51): WHAT(1-3,6) numeric; SDUM (blank or a listed keyword).
    // WHAT(4-5) are a material range in the per-material modes (manual 14759/14768);
    // the GLOBAL* modes apply everywhere, so no material names are suggested there.
    name: 'MULSOPT',
    fields: [...reals(1, 3), { id: 'WHAT(6)', type: 'real' }, { id: 'SDUM', type: 'name', allowed: MULSOPT_OPTIONS }],
    variants: [
      { when: { field: 'SDUM', blank: true }, label: 'per-material', fields: [materialField(4), materialField(5)] },
      {
        when: { field: 'SDUM', equals: ['FANO-ON', 'FANO-OFF', 'MLSH-ON', 'MLSH-OFF'] },
        label: 'per-material',
        fields: [materialField(4), materialField(5)]
      }
    ]
  },

  // ----- Scoring -----------------------------------------------------------
  {
    // USRBIN (7.22.89): WHAT(1) binning-type code (0-9 point-wise, 10-19
    // track-length); WHAT(2) scored particle/quantity (name or code); WHAT(3)
    // logical output unit (numeric). Mode-dependent: certain WHAT(2) quantities
    // are valid only point-wise (< 10) and others only track-length (≥ 10).
    name: 'USRBIN',
    fields: [
      { id: 'WHAT(1)', type: 'real', allowedNumbers: USRBIN_BINNINGS },
      scoredField(2),
      OUTPUT_UNIT
    ],
    variants: [
      {
        when: { field: 'WHAT(1)', numMin: 10 },
        label: 'track-length binning (WHAT(1) ≥ 10)',
        fields: [
          {
            id: 'WHAT(2)',
            type: 'real',
            allowName: true,
            disallowed: USRBIN_POINTWISE_ONLY,
            note: 'with a track-length binning (WHAT(1) ≥ 10); it is only valid for point-wise binning (WHAT(1) < 10)'
          }
        ]
      },
      {
        when: { field: 'WHAT(1)', numMax: 9 },
        label: 'point-wise binning (WHAT(1) < 10)',
        fields: [
          {
            id: 'WHAT(2)',
            type: 'real',
            allowName: true,
            disallowed: USRBIN_TRACK_ONLY,
            note: 'with a point-wise binning (WHAT(1) < 10); it is only valid for track-length binning (WHAT(1) ≥ 10)'
          }
        ]
      }
    ]
  },
  {
    // USRBDX (7.22.88): WHAT(1) is the composite binning code i1+i2*10+i3*100, a
    // closed 16-value set (see usrbdxCodes); WHAT(2) particle (name/code); WHAT(3)
    // output unit; WHAT(4-5) boundary regions (name or index). SDUM = detector name.
    name: 'USRBDX',
    fields: [
      { id: 'WHAT(1)', type: 'real', allowedNumbers: USRBDX_CODES },
      scoredField(2),
      OUTPUT_UNIT,
      { id: 'WHAT(4)', type: 'real', allowName: true },
      { id: 'WHAT(5)', type: 'real', allowName: true }
    ]
  },
  {
    // USRTRACK (7.22.94): WHAT(1) sign selects linear (>0) / logarithmic (<0)
    // energy binning — any magnitude is valid, so it is left unconstrained (a
    // closed {1,-1} set would wrongly reject e.g. 2.0); WHAT(2) particle;
    // WHAT(3) output unit; WHAT(4) region (name/index, -1 = all regions).
    name: 'USRTRACK',
    fields: [
      { id: 'WHAT(1)', type: 'real' },
      scoredField(2),
      OUTPUT_UNIT,
      { id: 'WHAT(4)', type: 'real', allowName: true }
    ]
  },
  {
    // USRCOLL (7.22.90): same field layout as USRTRACK.
    name: 'USRCOLL',
    fields: [
      { id: 'WHAT(1)', type: 'real' },
      scoredField(2),
      OUTPUT_UNIT,
      { id: 'WHAT(4)', type: 'real', allowName: true }
    ]
  },
  {
    // USRYIELD (7.22.95): WHAT(1) composite (dual sign) → unconstrained; WHAT(2)
    // particle; WHAT(3) output unit; WHAT(4-5) regions (name/index, negative
    // sentinels valid). SDUM is a detector name (or BEAMDEF, which re-tasks the
    // WHATs to numeric beam parameters — still tolerated by name/real fields).
    name: 'USRYIELD',
    fields: [
      scoredField(2),
      OUTPUT_UNIT,
      { id: 'WHAT(4)', type: 'real', allowName: true },
      { id: 'WHAT(5)', type: 'real', allowName: true }
    ]
  },
  {
    // EVENTBIN (7.22.25): mirrors USRBIN but with a sign overload on WHAT(1)
    // (negative = print only non-zero cells) → WHAT(1) left unconstrained.
    // WHAT(2) scored particle/quantity; WHAT(3) output unit.
    name: 'EVENTBIN',
    fields: [
      scoredField(2),
      OUTPUT_UNIT
    ]
  },
  {
    // AUXSCORE (7.22.3): WHAT(1) selects the estimator to attach to — a code 1-6
    // OR an estimator name; WHAT(2) particle/family filter (name/code, isotope
    // codes are large negatives → no sign); WHAT(4-5) detector index range
    // (name/index). SDUM (dose-conversion set) is left free (open list).
    name: 'AUXSCORE',
    fields: [
      { id: 'WHAT(1)', type: 'real', allowedNumbers: AUXSCORE_CODES, allowed: AUXSCORE_ESTIMATORS },
      scoredField(2),
      // WHAT(4-5) are a detector index range: user-defined names, nothing to suggest.
      { id: 'WHAT(4)', type: 'real', allowName: true },
      { id: 'WHAT(5)', type: 'real', allowName: true }
    ]
  },

  // ----- Activation & run --------------------------------------------------
  {
    // START (7.22.76): WHAT(1) max primary histories; WHAT(3) termination time in
    // seconds. The manual states only defaults (no sign constraint and no
    // uniqueness), so both fields are plain reals and the card is not a singleton.
    name: 'START',
    fields: [
      { id: 'WHAT(1)', type: 'real' },
      { id: 'WHAT(3)', type: 'real' }
    ]
  },
  {
    // RANDOMIZe (7.22.65): WHAT(1) logical file unit (> 0); WHAT(2) seed < 9.E8.
    // The manual does not state RANDOMIZ must be unique, so it is not a singleton.
    name: 'RANDOMIZ',
    fields: [
      { id: 'WHAT(1)', type: 'real', sign: 'positive' },
      { id: 'WHAT(2)', type: 'real', max: 9e8 }
    ]
  },
  {
    // IRRPROFIle (7.22.38): WHAT(1-6) are irradiation times / intensities
    // (numeric; negatives are meaningful — delete interval / treated as 0).
    name: 'IRRPROFI',
    fields: reals(1, 6)
  },
  {
    // DCYTIMES (7.22.12): WHAT(1-6) cooling times in seconds (numeric, any sign).
    name: 'DCYTIMES',
    fields: reals(1, 6)
  },
  {
    // DCYSCORE (7.22.11): WHAT(1) numeric; SDUM selects the estimator type.
    name: 'DCYSCORE',
    fields: [
      { id: 'WHAT(1)', type: 'real' },
      { id: 'SDUM', type: 'name', allowed: ESTIMATOR_TYPES }
    ]
  },
  {
    // RESNUCLEi (7.22.66): WHAT(1) type code, WHAT(3) max Z, WHAT(4) max M are
    // integers; WHAT(2) output unit and WHAT(6) numeric (dual sign → no rule).
    name: 'RESNUCLE',
    fields: [
      { id: 'WHAT(1)', type: 'integer' },
      { id: 'WHAT(2)', type: 'real' },
      { id: 'WHAT(3)', type: 'integer' },
      { id: 'WHAT(4)', type: 'integer' },
      { id: 'WHAT(6)', type: 'real' }
    ]
  },
  {
    // RADDECAY (7.22.64): WHAT(1-6) numeric flags/codes.
    name: 'RADDECAY',
    fields: reals(1, 6)
  },
  {
    // OPEN (7.22.53): WHAT(1) logical unit (integer, must not be 0; sign selects
    // formatted/unformatted); SDUM is the Fortran open status.
    name: 'OPEN',
    fields: [
      { id: 'WHAT(1)', type: 'integer', sign: 'non-zero' },
      { id: 'SDUM', type: 'name', allowed: OPEN_MODES }
    ]
  },

  // ----- Biasing -----------------------------------------------------------
  {
    // BIASING (7.22.7): heavily mode-dependent on the sign of WHAT(1), so only
    // WHAT(4) (region/particle number or name, in both modes) and the SDUM
    // keyword union are safe to constrain; blank SDUM is valid. With WHAT(1) < 0
    // the biasing is particle-based, so WHAT(3-4) name particles (manual
    // 7063/7070); otherwise WHAT(4) is a user-defined region.
    name: 'BIASING',
    fields: [
      { id: 'WHAT(4)', type: 'real', allowName: true },
      { id: 'SDUM', type: 'name', allowed: BIASING_OPTIONS }
    ],
    variants: [
      {
        when: { field: 'WHAT(1)', numMax: -1 },
        label: 'particle-based biasing (WHAT(1) < 0)',
        fields: [particleField(3), particleField(4)]
      }
    ]
  },
  {
    // EXPTRANS (7.22.27): the manual marks this whole card "! NOT IMPLEMENTED YET !"
    // (line 10817), so it has no effect in FLUKA4 — flagged via notAvailable, which
    // also suppresses the (now moot) field checks.
    name: 'EXPTRANS',
    notAvailable: true,
    fields: [{ id: 'WHAT(3)', type: 'real', allowName: true }]
  },
  {
    // LAM-BIAS (7.22.39): four SDUM-selected layouts; only the SDUM keyword set
    // (blank valid) is mode-independent and safe to enumerate. In the decay/
    // inelastic modes WHAT(3) names a material and WHAT(4-5) a particle range
    // (manual 12436/12448/12458); in DCY-DIRE those columns are direction
    // cosines, so no names are suggested there.
    name: 'LAM-BIAS',
    fields: [{ id: 'SDUM', type: 'name', allowed: LAMBIAS_OPTIONS }],
    variants: [
      {
        when: { field: 'SDUM', blank: true },
        label: 'decay + inelastic biasing',
        fields: [materialField(3), particleField(4), particleField(5)]
      },
      {
        when: { field: 'SDUM', equals: ['GDECAY'] },
        label: 'GDECAY biasing',
        fields: [materialField(3), particleField(4), particleField(5)]
      },
      {
        when: { field: 'SDUM', equals: ['DCDRBIAS'] },
        label: 'decay-direction biasing',
        fields: [particleField(4), particleField(5)]
      }
    ]
  },
  {
    // LOW-BIAS (7.22.40): single mode. WHAT(3) survival probability (0 = use
    // default, ≤ 1); WHAT(4-5) region range (name or index).
    name: 'LOW-BIAS',
    fields: [
      { id: 'WHAT(3)', type: 'real', sign: 'non-negative', max: 1 },
      { id: 'WHAT(4)', type: 'real', allowName: true },
      { id: 'WHAT(5)', type: 'real', allowName: true }
    ]
  },
  {
    // WW-FACTOr (7.22.96): WHAT(4-5) region range (name or index). SDUM is, by
    // exception, a NUMBER (the weight-window profile), not a keyword → not
    // constrained as a name/enum here.
    name: 'WW-FACTO',
    fields: [
      { id: 'WHAT(4)', type: 'real', allowName: true },
      { id: 'WHAT(5)', type: 'real', allowName: true }
    ]
  },
  {
    // WW-THRESh (7.22.98): WHAT(4-5) particle-number range (name or index); SDUM
    // = PRIMARY / NOPRIMAR (blank defaults to PRIMARY).
    name: 'WW-THRES',
    fields: [particleField(4), particleField(5), { id: 'SDUM', type: 'name', allowed: WWTHRES_OPTIONS }]
  },
  {
    // SCORE (7.22.69): WHAT(1-4) are particle or generalised-particle codes or
    // names (0 = empty slot, manual lines 18879/18917); WHAT(5-6)/SDUM not used.
    name: 'SCORE',
    fields: [scoredField(1), scoredField(2), scoredField(3), scoredField(4)]
  },

  // ----- Source, ions & particle control ----------------------------------
  {
    // DISCARD (7.22.17): WHAT(1-6) are particle ids or names to discard; a
    // leading minus cancels/undiscards, so no sign rule.
    name: 'DISCARD',
    fields: [discardField(1), discardField(2), discardField(3), discardField(4), discardField(5), discardField(6)]
  },
  {
    // HI-PROPErt (7.22.35): WHAT(1) Z, WHAT(2) A, WHAT(3) excitation/isomer. The
    // manual states only defaults (no explicit sign), and WHAT(3) flips meaning by
    // sign → numeric type only, no sign rule.
    name: 'HI-PROPE',
    fields: reals(1, 3)
  },
  {
    // IONTRANS (7.22.37): WHAT(1) is a discrete ion-transport flag spanning ≥1, 0
    // and several negative codes → numeric only, no range. SDUM/other WHATs unused.
    name: 'IONTRANS',
    fields: [{ id: 'WHAT(1)', type: 'real' }]
  },

  // ----- Electromagnetic & nuclear physics --------------------------------
  {
    // ELCFIELD (7.22.18): WHAT(1-3) tracking-precision params, WHAT(4-6) Ex,Ey,Ez
    // (any sign, 0 = use ELEFLD routine). All numeric; the manual states no sign
    // constraint → numeric type only.
    name: 'ELCFIELD',
    fields: reals(1, 6)
  },
  {
    // MUPHOTON (7.22.52): WHAT(1) flag in {-1,0,1,2}; WHAT(4-5) material range
    // (name or index). WHAT(2-3) reserved → unconstrained.
    name: 'MUPHOTON',
    fields: [{ id: 'WHAT(1)', type: 'real', allowedNumbers: [-1, 0, 1, 2] }, materialField(4), materialField(5)]
  },
  {
    // PAIRBREM (7.22.56): WHAT(1) flag in {0,±1,±2,±3}; WHAT(2-3) energy thresholds
    // (any sign); WHAT(4-5) material range (name or index).
    name: 'PAIRBREM',
    fields: [
      { id: 'WHAT(1)', type: 'real', allowedNumbers: [-3, -2, -1, 0, 1, 2, 3] },
      materialField(4),
      materialField(5)
    ]
  },
  {
    // PHOTONUC (7.22.58): WHAT(4-5) material range (name or index); SDUM selects
    // the interaction class (blank = photonuclear, or a listed keyword).
    name: 'PHOTONUC',
    fields: [materialField(4), materialField(5), { id: 'SDUM', type: 'name', allowed: PHOTONUC_OPTIONS }]
  },
  {
    // EMFFIX (7.22.22): repeating (material, fraction) triplets — WHAT(1/3/5) are
    // a material number or name; SDUM = PRINT / NOPRINT (blank valid).
    name: 'EMFFIX',
    fields: [
      materialField(1),
      materialField(3),
      materialField(5),
      { id: 'SDUM', type: 'name', allowed: ['PRINT', 'NOPRINT'] }
    ]
  },
  {
    // IONFLUCT (7.22.36): WHAT(4-5) material range (name or index); SDUM is a
    // PRIM-ION / not-PRIM-ION switch (only PRIM-ION selects primary-ionisation
    // mode), so it is not a closed enum. The flag WHATs use tri-state/reset
    // semantics → unconstrained.
    name: 'IONFLUCT',
    fields: [materialField(4), materialField(5), { id: 'SDUM', type: 'name' }]
  }
];
