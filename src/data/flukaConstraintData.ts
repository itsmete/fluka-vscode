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

/** SDUM processes selected by the PHYSICS card (manual 7.22.57). */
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
 * The curated card constraints. Grouped by area; ordered roughly by how common
 * each card is.
 */
export const FLUKA_CONSTRAINTS: readonly CardConstraint[] = [
  // ----- Beam & source -----------------------------------------------------
  {
    // BEAM (7.22.4): WHAT(1) imperatively required (>0 momentum / <0 energy);
    // must be present and non-zero. SDUM is the beam particle name.
    name: 'BEAM',
    singleton: true,
    fields: [
      { id: 'WHAT(1)', type: 'real', required: true, sign: 'non-zero' },
      { id: 'SDUM', type: 'name' }
    ]
  },
  {
    // BEAMPOSit (7.22.6): WHAT(1-5) are coordinates/cosines/radii (numeric, sign
    // depends on SDUM mode → no sign rule); WHAT(6) not used. SDUM selects the
    // source shape (blank and the listed volume modes).
    name: 'BEAMPOSI',
    fields: [...reals(1, 5), { id: 'SDUM', type: 'name', allowed: BEAMPOS_MODES }]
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
      { id: 'WHAT(6)', type: 'integer', sign: 'non-negative' },
      { id: 'SDUM', type: 'name' }
    ]
  },
  {
    // COMPOUND (7.22.8): must accompany a MATERIAL card of the same name;
    // WHAT(1/3/5) are content values (numeric, dual sign → no sign rule).
    name: 'COMPOUND',
    pairsWith: 'MATERIAL',
    fields: [
      { id: 'WHAT(1)', type: 'real' },
      { id: 'WHAT(3)', type: 'real' },
      { id: 'WHAT(5)', type: 'real' }
    ]
  },
  {
    // LOW-MAT (7.22.42): WHAT(1) FLUKA material by number or name (no default);
    // WHAT(2-4) low-energy library identifiers (integers).
    name: 'LOW-MAT',
    fields: [
      { id: 'WHAT(1)', type: 'real', allowName: true, required: true },
      { id: 'WHAT(2)', type: 'integer' },
      { id: 'WHAT(3)', type: 'integer' },
      { id: 'WHAT(4)', type: 'integer' }
    ]
  },
  {
    // ASSIGNMAt (7.22.1): material and region given by index or name.
    name: 'ASSIGNMA',
    fields: [
      { id: 'WHAT(1)', type: 'real', allowName: true, required: true },
      { id: 'WHAT(2)', type: 'real', allowName: true, required: true },
      { id: 'WHAT(3)', type: 'real', allowName: true },
      { id: 'WHAT(4)', type: 'real', allowName: true }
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
    // LATTICE (8.2.10): WHAT(1) container region and WHAT(4) lattice number are
    // required (no default) and may be given by name.
    name: 'LATTICE',
    fields: [
      { id: 'WHAT(1)', type: 'real', allowName: true, required: true },
      { id: 'WHAT(4)', type: 'real', allowName: true, required: true }
    ]
  },
  {
    // GEOBEGIN (7.22.32): WHAT(2) absolute accuracy (> 0); SDUM selects the
    // geometry format. Must be paired with a GEOEND card.
    name: 'GEOBEGIN',
    singleton: true,
    pairsWith: 'GEOEND',
    fields: [
      { id: 'WHAT(2)', type: 'real', sign: 'positive' },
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
    // MGNFIELD (7.22.50): WHAT(1-6) numeric. The step/accuracy fields are only
    // positive for a blank SDUM (uniform field); for a transformation-name SDUM
    // the same columns change meaning, so no sign rule is applied.
    name: 'MGNFIELD',
    fields: reals(1, 6)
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
    // listed keyword) selects the cut variant.
    name: 'EMFCUT',
    fields: [...reals(1, 3), { id: 'WHAT(6)', type: 'real' }, { id: 'SDUM', type: 'name', allowed: EMFCUT_OPTIONS }]
  },
  {
    // DELTARAY (7.22.14): WHAT(1-3,6) numeric; SDUM = PRINT/NOPRINT (or blank).
    name: 'DELTARAY',
    fields: [...reals(1, 3), { id: 'WHAT(6)', type: 'real' }, { id: 'SDUM', type: 'name', allowed: ['PRINT', 'NOPRINT'] }]
  },
  {
    // PART-THRes (7.22.57): WHAT(1) cutoff (dual sign → no sign rule).
    name: 'PART-THR',
    fields: [{ id: 'WHAT(1)', type: 'real' }]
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
    // TIME-CUT (7.22.83): WHAT(1-2) numeric transport-time cutoffs.
    name: 'TIME-CUT',
    fields: [
      { id: 'WHAT(1)', type: 'real' },
      { id: 'WHAT(2)', type: 'real' }
    ]
  },
  {
    // MULSOPT (7.22.51): WHAT(1-3,6) numeric; SDUM (blank or a listed keyword).
    name: 'MULSOPT',
    fields: [...reals(1, 3), { id: 'WHAT(6)', type: 'real' }, { id: 'SDUM', type: 'name', allowed: MULSOPT_OPTIONS }]
  },

  // ----- Scoring -----------------------------------------------------------
  {
    // USRBIN (7.22.94): WHAT(3) logical output unit (numeric). Other WHATs change
    // meaning with the binning type; the SDUM is a free detector name.
    name: 'USRBIN',
    fields: [OUTPUT_UNIT]
  },
  { name: 'USRBDX', fields: [OUTPUT_UNIT] },
  { name: 'USRTRACK', fields: [OUTPUT_UNIT] },
  { name: 'USRCOLL', fields: [OUTPUT_UNIT] },
  { name: 'USRYIELD', fields: [OUTPUT_UNIT] },

  // ----- Activation & run --------------------------------------------------
  {
    // START (7.22.76): WHAT(1) max primary histories (> 0); WHAT(3) termination
    // time in seconds (> 0).
    name: 'START',
    singleton: true,
    fields: [
      { id: 'WHAT(1)', type: 'real', sign: 'positive' },
      { id: 'WHAT(3)', type: 'real', sign: 'positive' }
    ]
  },
  {
    // RANDOMIZe (7.22.65): WHAT(1) logical file unit (> 0); WHAT(2) seed < 9.E8.
    name: 'RANDOMIZ',
    singleton: true,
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
  }
];
