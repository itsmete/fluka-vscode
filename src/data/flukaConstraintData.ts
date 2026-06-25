/**
 * Curated FLUKA card constraints, authored from a close reading of
 * `FLUKA_Manual.txt` (section 7.22). This is the single, typed source of truth;
 * `scripts/generateConstraints.ts` serialises it to the shipped
 * `resources/fluka-constraints.json`, which the diagnostics provider loads at
 * runtime.
 *
 * Coverage is deliberately partial and conservative: only cards whose field
 * semantics the manual states unambiguously are constrained here, so the
 * validator never flags a valid input. The schema is open-ended — new cards and
 * new per-field keys can be added over time without engine changes. Each entry
 * cites the manual behaviour it encodes.
 *
 * Notes that intentionally are *not* encoded as hard checks (to avoid false
 * positives): "not used" WHAT fields are commonly padded with 0.0 in real
 * inputs, so filling them is not flagged; fields with dual >0/<0 meanings carry
 * no sign restriction.
 */
import { CardConstraint } from '../providers/flukaConstraints';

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

/**
 * The curated card constraints. Ordered roughly by how common the card is.
 */
export const FLUKA_CONSTRAINTS: readonly CardConstraint[] = [
  {
    // BEAM (7.22.4): WHAT(1) is imperatively required (>0 momentum / <0 energy),
    // so it must be present and non-zero. SDUM is the beam particle name.
    name: 'BEAM',
    singleton: true,
    fields: [
      { id: 'WHAT(1)', type: 'real', required: true, sign: 'non-zero' },
      { id: 'SDUM', type: 'name' }
    ]
  },
  {
    // MATERIAL (7.22.46): WHAT(1) atomic number Z (0 when coupled to COMPOUND);
    // WHAT(3) density in g/cm^3 (> 0); WHAT(4) material index (> 0); WHAT(6)
    // mass number (≥ 0). SDUM is the material name.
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
    // ASSIGNMA (7.22.1): material and region are given as an index or a name
    // (name-based input), so numeric checks are relaxed via allowName.
    name: 'ASSIGNMA',
    fields: [
      { id: 'WHAT(1)', type: 'real', allowName: true, required: true },
      { id: 'WHAT(2)', type: 'real', allowName: true, required: true },
      { id: 'WHAT(3)', type: 'real', allowName: true },
      { id: 'WHAT(4)', type: 'real', allowName: true }
    ]
  },
  {
    // DEFAULTS (7.22.13): WHAT(1-6) not used; SDUM must be one of the listed
    // option sets and must not be left blank.
    name: 'DEFAULTS',
    singleton: true,
    fields: [{ id: 'SDUM', type: 'name', required: true, allowed: DEFAULTS_OPTIONS }]
  },
  {
    // START (7.22.76): WHAT(1) maximum number of primary histories (> 0);
    // WHAT(3) time left for termination, in seconds (> 0).
    name: 'START',
    singleton: true,
    fields: [
      { id: 'WHAT(1)', type: 'real', sign: 'positive' },
      { id: 'WHAT(3)', type: 'real', sign: 'positive' }
    ]
  },
  {
    // RANDOMIZe (7.22.65): WHAT(1) logical file unit (> 0); WHAT(2) seed,
    // any number < 9.E8.
    name: 'RANDOMIZ',
    singleton: true,
    fields: [
      { id: 'WHAT(1)', type: 'real', sign: 'positive' },
      { id: 'WHAT(2)', type: 'real', max: 9e8 }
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
  }
];
