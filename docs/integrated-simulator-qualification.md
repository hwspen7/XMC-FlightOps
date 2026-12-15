# QA-02 integrated simulator qualification

Scope: stock Laminar Research B738, X-Plane 12 Windows only. This is an offline evidence reviewer, not flight execution, provenance authentication, loaded-binary attestation or actual aviation certification.

## Collect inputs on one published build

1. Install the exact Windows runtime, restart X-Plane with the stock B738, and run `node scripts/check-maturity-release.cjs "G:\Steam\steamapps\common\X-Plane 12"`. Do not proceed on an unmatched disk identity.
2. Collect native flight reports from `runtime/flight-archives/route-reports/` (or the configured archive directory). Reports must record matching manifest/plugin hashes at session start and confirmed stop. Retain failed reports and assign them to their roles; never edit observations to force a pass.
3. Obtain the GitHub Actions API JSON for the **source SHA in the manifest**, not the later runtime-publication commit. With GitHub CLI and repository access:

```powershell
gh api repos/hwspen7/XMC-FlightOps/actions/runs/<quality-run-id> > quality-run.json
gh api repos/hwspen7/XMC-FlightOps/actions/runs/<quality-run-id>/jobs > quality-jobs.json
gh api repos/hwspen7/XMC-FlightOps/actions/runs/<publication-run-id> > publication-run.json
```

Use UTF-8 JSON (PowerShell 7). All four Quality Checks jobs and the Windows publication must have succeeded for the exact source revision. Offline review validates the supplied record structure and revision labels, not their origin.

## Campaign configuration

Copy `docs/qualification-campaign.example.json` to a working folder. Replace the source SHA, report paths and role arrays with actual report session IDs. Report paths are relative to the campaign file. List each report once; a session may serve compatible roles, but training and holdout for each model must be independent.

| Role | Required coverage |
| --- | --- |
| normal | Five or more distinct normal landings, covering calm, positive/negative crosswind, headwind and tailwind |
| weather | Normal wind matrix plus independent observed disturbance recovery; no unrelated failures |
| systems | Supported 20 subsystem and 15 control-request channels independently requested and matched |
| health | Actual observed confirmed faults with unavailable channel samples and valid recovery for the six tracked fault classes |
| ftc | All representative fault isolation, partial authority, control-law and stop-outcome cases in the FTC matrix |
| performanceTrain / performanceHoldout | Independent measured CG, thrust and takeoff/landing models for at least two observed runway condition codes |
| fuelTrain / fuelHoldout | Three training and two holdout complete independent missions with tank/flow and phase coverage |
| gainTrain / gainHoldout | Independent coupled identification, candidate screening and holdout |
| gainBaseline / gainTrial | One independent comparable baseline and one trial matching the screened candidate, with measured full closed-loop outcomes |
| mission | Complete independent geometry and airway/MORA/DEM missions, including at least one screened alternate |

See the individual qualification scripts and `independent-mission-qualification.md` for the supported simulator scope. A simulator may not expose all channels or sufficient passive excitation; such a case is UNVERIFIED, not a reason to substitute synthetic data or weaken thresholds. A missing-field episode is not proof of complete network-link loss.

```powershell
node scripts/qualify-integrated.cjs campaign.json "G:\Steam\steamapps\common\X-Plane 12"
```

The JSON output contains every gate, independent reviewer results, missing/failed evidence, source SHA, campaign and report hashes, and the overall result. Exit 0 = PASS, 1 = FAIL, 2 = UNVERIFIED. All 18 evidence gates plus exact-source CI, publication, disk identity and campaign consistency must pass for QA-02. No automatic gain activation. Test fixtures never qualify actual simulator outcomes.

### Physical campaign gate
The integrated FC-01 reviewer now invokes the stricter physical landing matrix, not the legacy wind-only suite. Distinct simulator sessions, arrival airport/runway length, measured mass and CG diversity, freshly recomputed recovery results and matched runtime protocol/file identities are required. A supplied cached recovery PASS cannot satisfy the reviewer. The matrix is an offline evidence review; no simulator run, report provenance or real-aircraft certification is implied.

The physical matrix also requires freshly recomputed, matched constant-rate and observed-trend touchdown forecast residuals for each eligible landing. Counts and residual consistency are validated; this establishes measurement coverage only, not calibrated confidence bounds or control-law suitability. Gain baseline and candidate trial sessions must be independent of the gain training and holdout sessions. Malformed reviewer verdicts cannot promote a campaign to PASS.

### Changed-route recovery terrain evidence

Set `XMC_TERRAIN_ROOT` to the independent local HGT dataset directory before running `qualify-actual-flight.cjs --physical-matrix` or `qualify-integrated.cjs`. The offline reviewer recomputes changed-route terrain evidence from exact native positions, measured MSL altitude, original and selected runway, and the observed runway switch. The full post-switch airborne trace, including the switch bracket, is screened with a buffered 1 km envelope and conservative 150 m DEM margin; tile hashes and coverage statistics are retained. Missing MSL or tiles, conflicting runway identity, or a mismatched review fingerprint cannot qualify; measured terrain conflicts fail. Serialized verdicts are not reused. This is independent post-flight observed-track screening, not preflight diversion clearance; the in-flight prohibition on replacing screened mission geometry remains unchanged. Older archives without measured MSL require new simulator evidence.
