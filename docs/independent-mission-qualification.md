# Independent simulator mission and fuel qualification

X-Plane 12 / stock Laminar B738 only. No actual aviation or dispatch use.

Independent missions resolve runways from installed scenery rather than archived trajectories. Geometry mode and local directed-airway mode are separate. Local airway mode requires a complete same-cycle X-Plane text navdata set, and respects airway altitude bands and enroute MORA. Synthetic terminal connections are not published SID/STAR/APPCH procedures; this implementation does not execute arbitrary CIFP/ARINC 424 procedures or certify obstacle clearance.

For full terrain screening, set `XMC_TERRAIN_ROOT` in the server environment to a directory containing local, independently sourced WGS84 HGT elevation tiles (1201 or 3601 signed big-endian samples per side; named like N39W083.hgt). The planner does not download DEM data, invent missing elevations, or silently switch to preview if screening fails. Select **Require local DEM corridor screening** and use local airway mode for airway cases. The selected departure, destination and optional alternate must have compatible local scenery runway records. Each complete primary/alternate corridor is screened with bounded lateral width, all interpolation vertices, exact continuous arc-length segments and tile SHA-256 labels. No terrain coverage claim is made for absent tiles or voids. Airport/runway elevation is from local scenery; the narrow synthetic runway corridor uses an explicit DEM uncertainty allowance. No obstacle database or clearance certification is implied.

For complete fuel evidence, choose an alternate, start with a measured fuel/mass/wind state, and record uninterrupted simulator feedback until the selected stop/parking endpoint. The budget includes taxi, phase-specific trip, contingency, full alternate profile and reserve. Default rates are experimental estimates, not approved operating data. Observed phase rates are provenance-labelled, and the independent whole-mission calibration reviewer never automatically deploys fitted factors.

After publishing and installing the matching runtime, collect actual reports. Offline checks:

```powershell
node scripts/qualify-independent-mission.cjs --matrix geometry.json airway.json
node scripts/qualify-mission-fuel.cjs --train train1.json train2.json train3.json --validate holdout1.json holdout2.json
```

The mission matrix needs distinct geometry and airway sessions and at least one full alternate terrain profile, on one recorded source revision. Fuel validation needs distinct complete training and held-out missions with measured phase coverage. Missing coverage is UNVERIFIED, a measured violation is FAIL. Test fixtures are not actual simulator reports. Runtime manifest and report labels do not authenticate report provenance.

Independent offline terrain review additionally checks actual geographic segment length, connection of adjacent geographic endpoints, declared minimum margin against recomputed margins, and the original synthetic-terminal/obstacle-unverified scope. This rejects disconnected or stationary segment archives with plausible cumulative distance labels. It does not independently authenticate DEM tile bytes or qualify a dynamically changed route.
