"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NATIVE_FIELDS = exports.NATIVE_METRIC_FIELDS = void 0;
exports.parseNativeTelemetry = parseNativeTelemetry;
exports.encodeNativeControl = encodeNativeControl;
exports.encodeNativeArm = encodeNativeArm;
exports.encodeNativeDisarm = encodeNativeDisarm;
exports.encodeNativeSuspend = encodeNativeSuspend;
exports.encodeNativeResume = encodeNativeResume;
exports.encodeNativeThrottle = encodeNativeThrottle;
exports.encodeNativeAction = encodeNativeAction;
exports.encodeNativePedal = encodeNativePedal;
exports.encodeRoute = encodeRoute;
const shared_1 = require("@xplane/shared");
// Wire metrics are distinct from flight model DataRefs. Unknown keys still fail closed.
exports.NATIVE_METRIC_FIELDS = {
    nativeLoopHz: 'loopHz',
    nativeAppliedFrames: 'appliedFrames',
    nativeSkippedSeq: 'skippedSequences',
    nativeMaxGapMs: 'maximumInputGapMs',
    nativeMaxApplyUs: 'maximumApplyUs',
    nativeControlAgeMs: 'controlAgeMs',
    nativeAckSeq: 'lastAckSequence',
};
const channels = [];
for (const key of ['engFlow', 'engEgt', 'engN1', 'engRPM', 'engPower', 'engThrust', 'engThrottle', 'wheelGround', 'wheelX', 'wheelAttachX', 'wheelRadius', 'wheelForce', 'wheelDeploy']) {
    for (let i = 0; i < (key.startsWith('eng') ? 16 : 10); i++)
        channels.push(`${key}${i}`);
}
exports.NATIVE_FIELDS = [
    ...channels, 'routeFmsEpoch', 'routeFmsStaging', 'routeFmsReceived', 'routeCockpitAxisMask', 'routeLinkedYokeRoll', 'routeLinkedYokePitch', 'routeLandingSwitchCount', 'routeLandingSwitchMatched', 'routeLandingBrightness', 'routeNavBrightness', 'routeTaxiBrightness', 'routeTillerOwned', 'routeTillerConflict', 'routeTillerDemand', 'routeTillerActual', 'incidentCatalog', 'incidentAvailable', 'incidentApplied', 'incidentDirty', 'routeTrimReady', 'routeTrimState', 'routeTrimWrites', 'routeControlExpected', 'routeControlMatched', 'routeControlMismatch', 'routeReverseReady', 'routeReverseState', 'routeReverseDemand', 'routeReverseHandle', 'routeReverseAttempt', 'routeReverseStowed', 'routeReverseLeft', 'routeReverseRight', 'routeSystemsExpected', 'routeSystemsMatched', 'routeSystemsMismatch', 'routeSystemsInhibited', 'routeEnvironmentReady', 'routeEnvironmentSet', 'routeSceneryStatus', 'routeMcpReady', 'routeMcpStatus', 'routeMcpSpeed', 'routeMcpAltitude', 'routeMcpHeading', 'routeMcpVertical', 'routeClockReady', 'routeClockCorrections', 'routeBlockedCommands', 'routeSimRateSet', 'routeGroundRateSet', 'routeSimTimeSec', 'routeHold', 'routeHoldCount', 'routeStallMs', 'routeStallWindowMs', 'routeSceneryLoadAgeMs', 'routeWatchdogDetail', 'routeStallWaitMs', 'routeStallAgeMs', 'routeLoopGapMs', 'routeCommandGapMs', 'routeLoopWorkUs', 'routeStaleCommands', 'routeFault', 'routeControlFault', 'routeFmsLegSync', 'routeFmsRequestedLeg', 'routeFmsFaultDetail', 'routeFmsFaultIndex', 'routeFmsFaultCount', 'routeFmsFaultDestination', 'routeFmsFaultFields', 'routeFmsAltitudeEvents', 'routeFmsAltitudeMismatchCount', 'routeFmsVerticalBlocked', 'routeFmsAltitudeIndex', 'routeFmsAltitudeExpected', 'routeFmsAltitudeActual', 'routeFmsAltitudeDelta', 'routeOwnershipFault', 'routeTerrainAttempts', 'routeTerrainMisses', 'routeTerrainMissingMask', 'routeChecks', 'routeVertical', 'routeRelease', 'routeClearance', 'routeFeatures', 'routeLoaded', 'routeDirector', 'routeNavBits', 'routeLeg', 'routeActive', 'routeCapability', 'groundTrackTrue', 'systemsCapability', 'systemsApplied', 'generatorNominalV', 'maxCabinDifferentialPa', 'windLayerM', 'layerShearKt', 'layerTurbulence',
    'engineCount', 'gearRetractable', 'gearSkids', 'airDensity', 'ambientPa', 'windVerticalMs', 'simRate', 'liftN', 'dragN', 'sideN', 'navLateralValid', 'navVerticalValid', 'navAidType', 'localVx', 'localAx', 'localVy', 'mslVelocityMps', 'localAy', 'localVz', 'localAz', 'rollMomentNm', 'pitchMomentNm', 'yawMomentNm',
    'nativeSampleTimeUs', 'nativeSampleSequence', 'windSpeedKnots', 'windFromTrueDegrees', 'nativePathIssuedMs',
    'engineRunningLeft', 'engineRunningRight', 'selectedHeadingDegrees', 'selectedVerticalSpeedFpm', 'flightDirectorMode', 'autopilotHeadingMode', 'autopilotAltitudeMode', 'autopilotNavMode', 'autopilotApproachMode', 'navDeviationDots', 'glideslopeDeviationDots', 'electricalBusVolts', 'batteryVolts', 'generatorLeftOn', 'generatorRightOn', 'hydraulicPressure1Raw', 'hydraulicPressure2Raw', 'hydraulicFluid1Ratio', 'cabinAltitudeFeet', 'cabinDifferentialPsi', 'cabinVerticalSpeedFpm', 'pitotHeatOn', 'wingAntiIceOn', 'wingIceRatio', 'nativeRiskScore', 'nativeFlightPhase', 'nativeHandlingRisk', 'nativePropulsionRisk', 'nativeSystemsRisk', 'nativeApproachRisk', 'nativeAlertFlags', 'nativeEventCount', 'nativeAnalysisSamples', 'nativeIasTrendKtMin', 'nativeAltitudeTrendFpm', 'nativeBankRmsDegrees',
    'normalLoadG', 'outsideAirTempC', 'n2LeftPercent', 'n2RightPercent', 'egtLeftC', 'egtRightC', 'fuelFlowLeftKgS', 'fuelFlowRightKgS', 'oilPressureLeftPsi', 'oilPressureRightPsi', 'grossWeightKg', 'fuelWeightKg',
    'rollDegrees', 'pitchDegrees', 'headingDegrees', 'indicatedAirspeedKnots', 'pilotIasKt', 'copilotIasKt', 'standbyIasKt', 'elevatorLeftDeg', 'elevatorRightDeg', 'aileronLeftDeg', 'aileronRightDeg', 'rudderDeflectionDeg', 'pilotAltitudeFt', 'pilotBaroInHg', 'copilotAltitudeFt', 'copilotBaroInHg', 'standbyAltitudeFt', 'standbyBaroInHg', 'pilotPitchInstrumentDeg', 'pilotRollInstrumentDeg', 'copilotPitchInstrumentDeg', 'copilotRollInstrumentDeg', 'cgPercentMac', 'regionRunwayFrictionCode',
    'speedVsoKnots', 'speedVsKnots', 'speedVfeKnots', 'speedVnoKnots', 'speedVneKnots', 'selectedAltitudeFeet',
    'groundSpeedKnots', 'altitudeFeet', 'verticalSpeedFpm', 'magneticHeadingDegrees',
    'trueAirspeedKnots', 'aglFeet', 'angleOfAttackDegrees', 'sideslipDegrees',
    'rollRateDegreesPerSecond', 'pitchRateDegreesPerSecond', 'yawRateDegreesPerSecond',
    'latitudeDegrees', 'longitudeDegrees', 'flightPathDegrees', 'machNumber',
    'throttleRatio', 'flapRatio', 'flapHandleRatio', 'flapDeployRatio', 'flapDetentCount', 'aircraftIcao', 'speedbrakeRatio', 'elevatorTrimRatio',
    'gearHandleDown', 'gearDeploy0Ratio', 'gearDeploy1Ratio', 'gearDeploy2Ratio', 'autopilotServosOn', 'n1LeftPercent', 'n1RightPercent',
    'simJoystickRollRatio', 'simJoystickPitchRatio', 'cockpitYokeRollRatio', 'cockpitYokePitchRatio',
    'effectiveRollRatio', 'effectivePitchRatio', 'rollOverrideState', 'pitchOverrideState',
    'nativeCommandRollRatio', 'nativeCommandPitchRatio',
    'rudderRatio', 'rudderOverrideState', 'leftBrakeRatio', 'rightBrakeRatio', 'wheelBrakeRatio',
    'reverseHandleRatio', 'reverseActive', 'gearDeploy0Ratio', 'gearDeploy1Ratio', 'gearDeploy2Ratio', 'onGround', 'autothrottleOn', 'mouseYokeActive', 'mouseYokeHideAvailable',
];
const KEYS = new Set(exports.NATIVE_FIELDS);
const NORMALIZED_CONTROL_FIELDS = new Set([
    'simJoystickRollRatio', 'simJoystickPitchRatio',
    'cockpitYokeRollRatio', 'cockpitYokePitchRatio',
    'effectiveRollRatio', 'effectivePitchRatio',
    'nativeCommandRollRatio', 'nativeCommandPitchRatio',
    'rudderRatio', 'rudderOverrideState', 'leftBrakeRatio', 'rightBrakeRatio', 'wheelBrakeRatio',
    'reverseHandleRatio', 'reverseActive', 'gearDeploy0Ratio', 'gearDeploy1Ratio', 'gearDeploy2Ratio', 'onGround', 'autothrottleOn', 'mouseYokeActive', 'mouseYokeHideAvailable',
]);
const ARM_ERRORS = new Set([
    'none',
    'missing-roll-override', 'missing-pitch-override',
    'missing-roll-input', 'missing-pitch-input',
    'readonly-roll-override', 'readonly-pitch-override',
    'readonly-roll-input', 'readonly-pitch-input',
    'roll-override-busy', 'pitch-override-busy', 'autopilot-active',
]);
const AUXILIARY_ACTIONS = new Set([
    'trim-up', 'trim-down', 'flaps-up', 'flaps-down', 'gear-toggle', 'spoilers-toggle',
    'view-left', 'view-right', 'view-up', 'view-down',
    'view-center', 'view-zoom-in', 'view-zoom-out',
]);
function parseNativeTelemetry(packet, token, onReject) {
    const reject = (reason) => { onReject?.(reason); return null; };
    if (packet.length > 12288 || packet.length < token.length + 12)
        return reject('packet-size');
    const fields = packet.toString('utf8').split('|');
    if (fields[0] !== 'XMT1' || fields[1] !== token || !/^armed=[01]$/.test(fields[2] ?? ''))
        return reject('authentication-or-header');
    const values = {};
    let livePlugin;
    let armError = null;
    const metrics = {};
    const seenMetrics = new Set();
    const pauseFields = {};
    for (const field of fields.slice(3)) {
        const index = field.indexOf('=');
        if (index <= 0)
            return reject('malformed-field');
        const key = field.slice(0, index);
        const value = field.slice(index + 1);
        if (key === 'live') {
            const match = /^(ready|busy|unsupported|placing|tracking|stopped|failed):(0|[1-9]\d{0,12})(?::([01])(?::([01]))?)?$/.exec(value);
            if (livePlugin || !match)
                return reject('invalid-field:' + key);
            livePlugin = { state: match[1], session: Number(match[2]), stockB738: match[3] === '1',
                ...(match[4] ? { replay: true, weather: match[4] === '1' } : {}) };
            continue;
        }
        if (key === 'armError') {
            if (armError !== null || !ARM_ERRORS.has(value))
                return reject('invalid-field:' + key);
            armError = value;
            continue;
        }
        if (key === 'simPaused' || key === 'nativeInterrupted' || key === 'pauseOwned') {
            if (Object.prototype.hasOwnProperty.call(pauseFields, key) || !/^[01]$/.test(value))
                return reject('invalid-field:' + key);
            pauseFields[key] = value === '1';
            continue;
        }
        if (Object.prototype.hasOwnProperty.call(exports.NATIVE_METRIC_FIELDS, key)) {
            const name = exports.NATIVE_METRIC_FIELDS[key];
            if (seenMetrics.has(key) || value.length > 16 || !/^(0|[1-9]\d*)$/.test(value))
                return reject('invalid-field:' + key);
            const parsed = Number(value);
            if (!Number.isSafeInteger(parsed) || parsed > 1_000_000_000)
                return reject('invalid-field:' + key);
            metrics[name] = parsed;
            seenMetrics.add(key);
            continue;
        }
        if (key === 'incidentCatalog') {
            if (values.incidentCatalog != null || !/^[0-9a-f]{12,512}$/.test(value))
                return reject('invalid-field:' + key);
            values.incidentCatalog = value.startsWith(shared_1.failureDigest) && value.length === shared_1.failureDigest.length + shared_1.catalogDigits ? value : '';
            continue;
        }
        if (key === 'aircraftIcao') {
            if (Object.prototype.hasOwnProperty.call(values, key) || !/^[A-Za-z0-9-]{2,8}$/.test(value))
                return reject('invalid-field:' + key);
            values.aircraftIcao = value.toUpperCase();
            continue;
        }
        if (!KEYS.has(key))
            return reject('unknown-field');
        if (Object.prototype.hasOwnProperty.call(values, key) || value.length > 32 || value.trim() === '')
            return reject('invalid-field:' + key);
        const parsed = Number(value);
        if (!Number.isFinite(parsed))
            return reject('invalid-field:' + key);
        if ((key === 'nativeSampleTimeUs' || key === 'nativeSampleSequence' || key === 'nativePathIssuedMs') && (!Number.isSafeInteger(parsed) || parsed < 0))
            return reject('invalid-field:' + key);
        if ((NORMALIZED_CONTROL_FIELDS.has(key) && (parsed < -1.01 || parsed > 1.01)) ||
            ((key === 'rollOverrideState' || key === 'pitchOverrideState' || key === 'rudderOverrideState' ||
                key === 'reverseActive' || key === 'onGround' || key === 'autothrottleOn' || key === 'mouseYokeActive' ||
                key === 'mouseYokeHideAvailable') && parsed !== 0 && parsed !== 1))
            return reject('invalid-field:' + key);
        if (key === 'routeCockpitAxisMask' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 7))
            return reject('invalid-field:' + key);
        if (['routeLandingSwitchCount', 'routeLandingSwitchMatched'].includes(key) && (!Number.isInteger(parsed) || parsed < 0 || parsed > 16))
            return reject('invalid-field:' + key);
        if (['routeLandingBrightness', 'routeNavBrightness', 'routeTaxiBrightness'].includes(key) && (parsed < 0 || parsed > 1.01))
            return reject('invalid-field:' + key);
        if (['routeLinkedYokeRoll', 'routeLinkedYokePitch'].includes(key) && Math.abs(parsed) > 1.01)
            return reject('invalid-field:' + key);
        if (['routeTillerOwned', 'routeTillerConflict'].includes(key) && ![0, 1].includes(parsed))
            return reject('invalid-field:' + key);
        if (key === 'routeTillerActual' && Math.abs(parsed) > 90)
            return reject('invalid-field:' + key);
        if (key === 'routeTillerDemand' && Math.abs(parsed) > 25.01)
            return reject('invalid-field:' + key);
        if (key === 'routeClearance' && (!Number.isInteger(parsed) || parsed < -9000 || parsed > 30000))
            return reject('invalid-field:' + key);
        if (key === 'routeFmsEpoch' || key === 'routeFmsStaging' || key === 'routeFmsReceived' || key === 'routeChecks' || key === 'routeVertical' || key === 'routeRelease' || key === 'routeFeatures' || key === 'routeLoaded' || key === 'routeDirector' || key === 'routeNavBits' || key === 'routeLeg') {
            const max = { routeFmsEpoch: 4, routeFmsStaging: 4, routeFmsReceived: 96, routeChecks: 31, routeVertical: 3, routeRelease: 4, routeFeatures: 7, routeLoaded: 96, routeDirector: 4, routeNavBits: 7, routeLeg: 100 }[key];
            if (!Number.isInteger(parsed) || parsed < 0 || parsed > max)
                return reject('invalid-field:' + key);
        }
        if (key.startsWith('incident') && (!Number.isInteger(parsed) || parsed < 0 || parsed > (key === 'incidentAvailable' ? 63 : 2 ** shared_1.maxEvents - 1)))
            return reject('invalid-field:' + key);
        if (['routeControlExpected', 'routeControlMatched', 'routeControlMismatch'].includes(key) && (!Number.isInteger(parsed) || parsed < 0 || parsed > 32767))
            return reject('invalid-field:' + key);
        if (key === 'regionRunwayFrictionCode' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 15))
            return reject('invalid-field:' + key);
        if (['routeSystemsExpected', 'routeSystemsMatched', 'routeSystemsMismatch'].includes(key) && (!Number.isInteger(parsed) || parsed < 0 || parsed > 1048575))
            return reject('invalid-field:' + key);
        if (key === 'routeSystemsInhibited' && ![0, 1].includes(parsed))
            return reject('invalid-field:' + key);
        if (['routeReverseReady', 'routeReverseStowed'].includes(key) && ![0, 1].includes(parsed))
            return reject('invalid-field:' + key);
        if (key === 'routeReverseAttempt' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 4))
            return reject('invalid-field:' + key);
        if (key === 'routeReverseHandle' && (parsed < -1.02 || parsed > 1.02))
            return reject('invalid-field:' + key);
        if (key === 'routeReverseState' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 5))
            return reject('invalid-field:' + key);
        if (['routeReverseDemand', 'routeReverseLeft', 'routeReverseRight'].includes(key) && (parsed < 0 || parsed > 1))
            return reject('invalid-field:' + key);
        if (key === 'routeTrimReady' && ![0, 1].includes(parsed))
            return reject('invalid-field:' + key);
        if (key === 'routeTrimState' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 4))
            return reject('invalid-field:' + key);
        if (key === 'routeTrimWrites' && (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 1000000000))
            return reject('invalid-field:' + key);
        if (['routeEnvironmentReady', 'routeEnvironmentSet'].includes(key) && ![0, 1].includes(parsed))
            return reject('invalid-field:' + key);
        if (key === 'routeSceneryStatus' && ![0, 1, 2].includes(parsed))
            return reject('invalid-field:routeSceneryStatus');
        if (key === 'routeMcpReady' && ![0, 1].includes(parsed))
            return reject('invalid-field:routeMcpReady');
        if (key === 'routeMcpStatus' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 15))
            return reject('invalid-field:routeMcpStatus');
        if (key === 'routeClockReady' && ![0, 1].includes(parsed))
            return reject('invalid-field:routeClockReady');
        if (['routeClockCorrections', 'routeBlockedCommands', 'routeSimRateSet', 'routeGroundRateSet'].includes(key) && (!Number.isInteger(parsed) || parsed < 0 || parsed > 1000000000))
            return reject('invalid-field:' + key);
        if (key === 'routeSimTimeSec' && (parsed < 0 || parsed > 1000000000))
            return reject('invalid-field:routeSimTimeSec');
        if (key === 'routeHold' && ![0, 1].includes(parsed))
            return reject('invalid-field:routeHold');
        if ((key === 'routeWatchdogDetail' || key === 'routeStallWaitMs' || key === 'routeStallAgeMs') &&
            (!Number.isInteger(parsed) || parsed < 0 || parsed > (key === 'routeWatchdogDetail' ? 7 : key === 'routeStallAgeMs' ? 1500 : 1e9)))
            return reject('invalid-field:' + key);
        if (key === 'routeSceneryLoadAgeMs' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 10000))
            return reject('invalid-field:' + key);
        if (key === 'routeStallWindowMs' && (!Number.isInteger(parsed) || parsed <= 200 || parsed > 750))
            return reject('invalid-field:' + key);
        if (key === 'routeStallMs' && (!Number.isInteger(parsed) || parsed !== 0 && (parsed < 300 || parsed > 1050)))
            return reject('invalid-field:' + key);
        if (['routeHoldCount', 'routeLoopGapMs', 'routeCommandGapMs', 'routeLoopWorkUs', 'routeStaleCommands'].includes(key) && (!Number.isInteger(parsed) || parsed < 0 || parsed > 1000000000))
            return reject('invalid-field:' + key);
        if (['routeFmsFaultDetail', 'routeFmsFaultFields', 'routeOwnershipFault'].includes(key) && (!Number.isInteger(parsed) || parsed < 0 || parsed > (key === 'routeOwnershipFault' ? 511 : key === 'routeFmsFaultFields' ? 7 : 9)))
            return reject('invalid-field:' + key);
        if (['routeFmsFaultIndex', 'routeFmsFaultCount', 'routeFmsFaultDestination'].includes(key) && (!Number.isInteger(parsed) || parsed < -1 || parsed > 1000))
            return reject('invalid-field:' + key);
        if (['routeTerrainAttempts', 'routeTerrainMisses', 'routeTerrainMissingMask'].includes(key) && (!Number.isInteger(parsed) || parsed < 0 || parsed > (key === 'routeTerrainMissingMask' ? 63 : 1000000000)))
            return reject('invalid-field:' + key);
        if (key === 'routeControlFault' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 12))
            return reject('invalid-field:routeControlFault');
        if (key === 'routeFmsAltitudeEvents' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 1000000000))
            return reject('invalid-field:' + key);
        if (key === 'routeFmsAltitudeMismatchCount' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 96))
            return reject('invalid-field:' + key);
        if (key === 'routeFmsVerticalBlocked' && ![0, 1].includes(parsed))
            return reject('invalid-field:' + key);
        if (key === 'routeFmsAltitudeIndex' && (!Number.isInteger(parsed) || parsed < -1 || parsed > 95))
            return reject('invalid-field:' + key);
        if (key === 'routeFmsAltitudeExpected' && (!Number.isInteger(parsed) || parsed < -2000 || parsed > 51000))
            return reject('invalid-field:' + key);
        if (['routeFmsAltitudeActual', 'routeFmsAltitudeDelta'].includes(key) && (!Number.isSafeInteger(parsed) || Math.abs(parsed) > 2147540000))
            return reject('invalid-field:' + key);
        if (key === 'routeFmsRequestedLeg' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 96))
            return reject('invalid-field:' + key);
        if (key === 'routeFmsLegSync' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 2))
            return reject('invalid-field:routeFmsLegSync');
        if (key === 'routeFault' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 15))
            return reject('invalid-field:routeFault');
        if (key === 'routeActive' && parsed !== 0 && parsed !== 1)
            return reject('invalid-field:' + key);
        if (key === 'routeCapability' && ![0, 1, 2].includes(parsed))
            return reject('invalid-field:' + key);
        if (key === 'engineCount' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 16))
            return reject('invalid-field:' + key);
        if ((key.startsWith('wheelGround') || ['gearRetractable', 'gearSkids', 'navVerticalValid', 'navLateralValid'].includes(key)) && parsed !== 0 && parsed !== 1)
            return reject('invalid-field:' + key);
        if (key === 'flapDetentCount' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 10))
            return reject('invalid-field:' + key);
        if (key === 'nativeFlightPhase' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 12))
            return reject('invalid-field:' + key);
        if (key === 'windSpeedKnots' && (parsed < 0 || parsed > 600))
            return reject('invalid-field:' + key);
        if (key === 'windFromTrueDegrees' && (parsed < 0 || parsed > 360))
            return reject('invalid-field:' + key);
        if (['nativeHandlingRisk', 'nativePropulsionRisk', 'nativeSystemsRisk', 'nativeApproachRisk'].includes(key) && (!Number.isInteger(parsed) || parsed < 0 || parsed > 100))
            return reject('invalid-field:' + key);
        if (key === 'nativeRiskScore' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 100))
            return reject('invalid-field:' + key);
        if (key === 'nativeAlertFlags' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 2047))
            return reject('invalid-field:' + key);
        if ((key === 'nativeEventCount' || key === 'nativeAnalysisSamples') && (!Number.isInteger(parsed) || parsed < 0 || parsed > 1000000))
            return reject('invalid-field:' + key);
        if (key === 'hydraulicFluid1Ratio' && (parsed < 0 || parsed > 1.01))
            return reject('invalid-field:' + key);
        if ((key === 'engineRunningLeft' || key === 'engineRunningRight' || key === 'generatorLeftOn' || key === 'generatorRightOn') && parsed !== 0 && parsed !== 1)
            return reject('invalid-field:' + key);
        values[key] = parsed;
    }
    const se = values.routeSystemsExpected, sm = values.routeSystemsMatched, sf = values.routeSystemsMismatch, si = values.routeSystemsInhibited;
    if ([se, sm, sf, si].some(x => x != null)) {
        if (se == null || sm == null || sf == null || si == null || (sm & sf) !== 0 || ((sm | sf) & ~se) !== 0 || (si === 1 && (se !== 0 || sm !== 0 || sf !== 0)))
            return reject('inconsistent-subsystem-readback');
    }
    const expected = values.routeControlExpected, matched = values.routeControlMatched, mismatch = values.routeControlMismatch;
    if (expected != null || matched != null || mismatch != null) {
        if (expected == null || matched == null || mismatch == null || (matched & mismatch) !== 0 || ((matched | mismatch) & ~expected) !== 0)
            return reject('inconsistent-route-control-readback');
    }
    if (!values.incidentCatalog && ((values.incidentApplied ?? 0) > 63 || (values.incidentDirty ?? 0) > 63))
        return reject('invalid-field:incidentCatalog');
    if (fields[2] === 'armed=1' && armError !== null && armError !== 'none')
        return reject('inconsistent-arm-state');
    const pauseCount = Object.keys(pauseFields).length;
    if (pauseCount !== 0 && pauseCount !== 3)
        return reject('incomplete-pause-state');
    if (pauseCount === 3 && pauseFields.pauseOwned && (!pauseFields.nativeInterrupted || !pauseFields.simPaused))
        return reject('inconsistent-pause-state');
    return {
        ...(livePlugin && { livePlugin }),
        armed: fields[2] === 'armed=1', armError, values,
        ...(seenMetrics.size ? { metrics } : {}),
        ...(pauseCount === 3 ? { pause: {
                simPaused: pauseFields.simPaused,
                nativeInterrupted: pauseFields.nativeInterrupted,
                pauseOwned: pauseFields.pauseOwned,
            } } : {}),
    };
}
function encodeNativeControl(token, sequence, roll, pitch) {
    if (!Number.isSafeInteger(sequence) || sequence < 0 ||
        !Number.isFinite(roll) || Math.abs(roll) > 1 ||
        !Number.isFinite(pitch) || Math.abs(pitch) > 1) {
        throw new Error('Invalid native control frame');
    }
    return Buffer.from(`XMC1|${token}|CTRL|${sequence}|${roll}|${pitch}`, 'ascii');
}
function encodeNativeArm(token) {
    return Buffer.from(`XMC1|${token}|ARM`, 'ascii');
}
function encodeNativeDisarm(token) {
    return Buffer.from(`XMC1|${token}|DISARM`, 'ascii');
}
function encodeNativeSuspend(token) {
    return Buffer.from(`XMC1|${token}|SUSPEND`, 'ascii');
}
function encodeNativeResume(token) {
    return Buffer.from(`XMC1|${token}|RESUME`, 'ascii');
}
function encodeNativeThrottle(token, ratio) {
    if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1)
        throw new Error('Invalid throttle ratio');
    return Buffer.from(`XMC1|${token}|THROTTLE|${ratio}`, 'ascii');
}
function encodeNativeAction(token, action) {
    if (!AUXILIARY_ACTIONS.has(action))
        throw new Error('Invalid auxiliary action');
    return Buffer.from(`XMC1|${token}|ACTION|${action}`, 'ascii');
}
function encodeNativePedal(token, action, value) {
    if (!Number.isFinite(value) || (action === 'rudder' ? Math.abs(value) > 1 : value < 0 || value > 1))
        throw new Error('Invalid native pedal control');
    const command = { rudder: 'RUDDER', brakes: 'BRAKES', reverse: 'REVERSE' }[action];
    return Buffer.from(`XMC1|${token}|${command}|${value}`, 'ascii');
}
// A separate packet type prevents the legacy pose writer from receiving any
// part of a physics run. Start coordinates are immutable for the whole run.
function encodeRoute(token, session, at, command, weather) {
    const { start, initialize, inputs: p } = command;
    const fields = ['XMC1', token, 'FLY', session, at, start.lat.toFixed(8), start.lon.toFixed(8), start.course.toFixed(5), Number(initialize),
        ...[p.roll, p.pitch, p.yaw, p.throttle, p.brakes, p.gear, p.flap, p.spoiler, p.lights].map(v => v.toFixed(6))];
    const o = command.ops;
    if (o) {
        fields[2] = o.mcp ? 'MCP' : 'OPS';
        fields.push(o.count, o.index, (o.fix?.lat ?? 0).toFixed(7), (o.fix?.lon ?? 0).toFixed(7), o.fix?.altitude ?? 0, Number(o.engage), o.knots.toFixed(2), o.selected, Math.round(o.tow), Math.round(o.moment), Number(o.park), Number(o.ground));
        if (o.mcp)
            fields.push((o.headingTrue ?? 0).toFixed(5), Math.round(o.verticalFpm ?? 0));
        if (o.mcp && command.historicalClock) {
            fields[2] = 'ENV';
            fields.push(command.historicalClock.day, command.historicalClock.seconds);
        }
    }
    if (weather)
        fields.push(...[weather.qnh, weather.seaC, weather.cloud, weather.rain, ...weather.winds.flatMap(w => [w.speed, w.direction])].map(v => v.toFixed(5)));
    if (p.reverse !== undefined) {
        if (!Number.isFinite(p.reverse) || p.reverse < 0 || p.reverse > 1 || (p.reverse > 0 && (p.throttle !== 0 || p.gear !== 1 || initialize || o?.engage || o?.park || o?.tow || o?.moment)))
            throw Error('Invalid simulator reverse request');
        fields.push('REV', p.reverse.toFixed(6));
    }
    if (p.reverseAttempt !== undefined) {
        if (!Number.isInteger(p.reverseAttempt) || p.reverseAttempt < 0 || p.reverseAttempt > 4 || (initialize && p.reverseAttempt !== 0))
            throw Error('Invalid simulator reverse attempt');
        fields.push('RAT', p.reverseAttempt);
    }
    if (o?.replan !== undefined) {
        if (!Number.isSafeInteger(o.replan) || o.replan < 1 || o.replan > 4 || o.replan !== p.reverseAttempt || initialize || o.engage || o.park || o.tow || o.moment || o.ground || command.incident || p.reverse || o.count < 2 || o.count > 96 || !Number.isInteger(o.index) || o.index < 0 || o.index >= o.count || !o.fix)
            throw Error('Invalid recovery FMS transfer');
        fields.push('RFM', o.replan);
    }
    if (command.incident) {
        const { slots, allowed, mask } = command.incident;
        fields.push(slots ? 'INC:' + shared_1.failureDigest + ':' + slots.join(',') : 'INC', allowed, mask);
    }
    return Buffer.from(fields.join('|'), 'ascii');
}
//# sourceMappingURL=native-protocol.js.map