# Changelog

All notable changes to the FLUKA VS Code extension are documented here. The
format is based on [Keep a Changelog](https://keepachangelog.com/), and the
project follows semantic versioning.

## [0.4.0] — 2026-07-09

Correctness and robustness pass from a full audit of the extension, plus value
completion for name-accepting fields.

### Fixed

- **Card recognition** — the common 7-character short form `BEAMPOS` is now
  recognised (previously flagged "unknown card", never validated and not
  highlighted). Added a card-name alias map and `VOXELS` highlighting.
- **Free-format handling** — a `GLOBAL` card no longer silently disables all
  validation; free format is now gated on `GLOBAL` WHAT(4)=2/3, and `FREE`/`FIXED`
  toggle validation per region instead of for the whole document.
- **In-line comments** — text after a `!` is stripped before parsing, so a
  trailing comment is no longer read as WHAT/SDUM data or counted toward the line
  length.
- **Free format** — the columns 9-10 rule no longer fires on free-format input.
  The layout layer and the constraint engine now share one free-format scan, so
  they cannot disagree about which lines are column-sensitive.
- **Quick fixes** — value and option fixes now rewrite the whole 10-column field
  (padded to width) instead of the trimmed token, so they never shift downstream
  fields out of their columns. Added "Remove this duplicate card" and made paired
  -card insertion respect the document's line ending.
- **False positives removed** — relaxed rules the manual does not require:
  `GEOBEGIN` WHAT(2)=0, `LATTICE` WHAT(4)/`ASSIGNMA` WHAT(1)-(2) blank,
  `USRTRACK`/`USRCOLL` binning magnitude, `LOW-BIAS` WHAT(3)=0, `IONFLUCT` SDUM,
  unsupported `BEAM`/`RANDOMIZ`/`START` singletons and `START` sign rules. The
  >80-column check now ignores trailing whitespace, and `parseFlukaNumber` accepts
  Fortran implicit-exponent reals (`1.5+3`). A free-text filename line after
  `OPEN`/`PLOTGEOM` is no longer mistaken for a card typo.
- **Hover text** — fixed garbled summaries (stray "No", absorbed continuation
  /sub-header text) in the generated card documentation.
- **Messages** — clearer, consistent wording (single product name, grammatical
  suggestion lists, mode-labelled ignored-field hints).

### Added

- **Value completion for nominal fields.** While the cursor is in a WHAT/SDUM
  field that takes a name, the extension now suggests the values FLUKA accepts
  there — beam particles, generalised particles (scored quantities), pre-defined
  materials, enumerated SDUM options and valid numeric codes — each labelled with
  its FLUKA code and the manual's description. The catalogues are parsed from the
  manual's own tables (Sections 5.1 and 5.2) into `resources/fluka-values.json`.
  Suggestions are mode-aware (they honour the active card variant and never offer
  a value the validator would reject) and insertion preserves the field's
  fixed-column width. Region, detector and lattice names are user-defined and are
  deliberately not suggested.
- Corrected/added the fields that take a catalogue name: `MATERIAL` WHAT(5),
  `COMPOUND` WHAT(2/4/6), `ASSIGNMA` WHAT(6), `DELTARAY`/`MULSOPT`/`EMFCUT`
  WHAT(4-5) (materials), `PART-THR` WHAT(2-3), `TIME-CUT` WHAT(4-5),
  `LAM-BIAS`/`BIASING` (particles). `ASSIGNMA` WHAT(4) is a step length, not a
  name, and is no longer treated as one.
- **Region and material names from your own input.** Value completion also offers
  the geometry regions and the MATERIAL/COMPOUND names the file declares, listed
  before the manual's catalogue.
- **Hover states what each field accepts** — its option set, valid codes, the name
  catalogues it draws from, and whether it is required.
- Provider integration tests: the quick-fix and completion providers are driven
  through an in-memory `vscode` stub and their edits are applied and checked, so a
  fix can never silently break the fixed-column layout again.
- End-to-end test asserting the sample fixture produces zero diagnostics, and a
  parity test guarding that the shipped JSON resources match their sources.
- README, this changelog, an `.editorconfig`, an ESLint setup (enforcing the
  no-console / no-any house rules) and a CI workflow running lint + tests.

### Changed

- Default `npm test` now runs the unit suite (the previous target referenced a
  non-existent runner); the package build regenerates resources first.

## [0.3.0]

- Mode-dependent constraint engine and expansion to 53 cards.
- Flag not-implemented cards and mode-unused fields; enriched quick fixes.

## [0.2.0]

- Card-name typo detection with quick fixes; constraint coverage to 35 cards.

## [0.1.0]

- Initial release: TextMate grammar, fixed-column diagnostics, hover from the
  FLUKA manual, and card-name completion with templates.
