"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.missionDigest = missionDigest;
exports.prepareIndependentMission = prepareIndependentMission;
const node_crypto_1 = require("node:crypto");
const mission_1 = require("./mission");
const route_1 = require("./route");
const fuel_mission_1 = require("./fuel-mission");
const terrain_corridor_1 = require("./terrain-corridor");
function missionDigest(points, plan) {
    return (0, node_crypto_1.createHash)('sha256').update(JSON.stringify({ departure: plan.departure, arrival: plan.arrival, navigation: plan.navigation ?? null, geometry: points.map(p => [p.lat, p.lon, p.mslM]), terrain: plan.terrain ?? null, alternate: plan.missionEvidence ? { distance: plan.missionEvidence.alternateRouteDistanceM, digest: plan.missionEvidence.alternateDigest ?? null, runway: plan.missionEvidence.alternateRunway ?? null, phases: plan.missionEvidence.alternatePhaseDistances ?? null, airway: plan.missionEvidence.alternateAirwayPlan ?? null, terrain: plan.missionEvidence.alternateTerrain ?? null } : null })).digest('hex');
}
async function prepareIndependentMission(request, resolve, nav, root, now = Date.now(), provider) {
    const q = request;
    if (!q || q.terrainMode !== undefined && q.terrainMode !== 'required' && q.terrainMode !== 'preview')
        throw Error('Invalid terrain planning mode');
    const leg = (0, mission_1.missionRoute)(q, resolve, now, nav), plan = leg.info.plan;
    const strict = q.terrainMode === 'required';
    if (strict && !root && !provider)
        throw Error('Set XMC_TERRAIN_ROOT to a local HGT elevation dataset for required terrain screening');
    const make = provider ?? (() => (0, terrain_corridor_1.localTerrain)(root));
    if (strict) {
        plan.terrain = await (0, terrain_corridor_1.screenTerrain)(leg.points, plan.departure, plan.arrival, make());
        if (plan.navigation)
            plan.navigation.terminalClearance = plan.navigation.procedures ? 'terrain-screened-procedures' : 'terrain-screened-synthetic';
        if (plan.navigation?.procedures)
            plan.terrain.terminalScope = 'published-procedure-corridor';
    }
    let alternateTerrain, alternateRouteDistanceM = null, alternateDigest, alternateAirwayPlan;
    if (q.alternate && q.alternateRunway) {
        // Build a complete independent missed-destination-to-alternate route,
        // using the selected destination runway as the synthetic departure.
        const alt = (0, mission_1.missionRoute)({ origin: q.destination, departureRunway: q.arrivalRunway, destination: q.alternate, arrivalRunway: q.alternateRunway, navigationMode: q.navigationMode, cruiseAltitudeFt: q.cruiseAltitudeFt }, resolve, now, nav);
        alternateRouteDistanceM = alt.info.plan.distanceM;
        const profile = new route_1.FlightRoute(alt.points, alt.info.plan, false, true);
        leg.info.missionAlternate = { runway: alt.info.plan.arrival.name, distanceM: alternateRouteDistanceM, phaseDistances: (0, fuel_mission_1.remainingFuelDistances)(profile, profile.total) };
        if (strict)
            alternateTerrain = await (0, terrain_corridor_1.screenTerrain)(alt.points, alt.info.plan.departure, alt.info.plan.arrival, make());
        alt.info.plan.terrain = alternateTerrain;
        alternateAirwayPlan = alt.info.plan.navigation;
        if (alternateTerrain && alternateAirwayPlan) {
            alternateAirwayPlan.terminalClearance = alternateAirwayPlan.procedures ? 'terrain-screened-procedures' : 'terrain-screened-synthetic';
            if (alternateAirwayPlan.procedures)
                alternateTerrain.terminalScope = 'published-procedure-corridor';
        }
        alternateDigest = missionDigest(alt.points, alt.info.plan);
    }
    plan.missionEvidence = { version: 'independent-mission-1', digest: '', routeDistanceM: plan.distanceM, fixCount: leg.points.length, source: 'local-scenery', navigation: plan.navigation ? 'airway' : 'geometry', alternateRouteDistanceM, ...(plan.terrain ? { terrain: plan.terrain } : {}), ...(alternateTerrain ? { alternateTerrain } : {}), airwayPlan: plan.navigation, alternateAirwayPlan, alternateDigest, alternateRunway: leg.info.missionAlternate?.runway, alternatePhaseDistances: leg.info.missionAlternate?.phaseDistances };
    plan.missionEvidence.digest = missionDigest(leg.points, plan);
    return leg;
}
//# sourceMappingURL=mission-preparation.js.map