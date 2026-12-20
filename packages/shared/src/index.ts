export type ControlMode = 'yoke' | 'sidestick';

export interface ControlFrame {
  sequence: number;
  roll: number;
  pitch: number;
  sensorRateHz?: number;
  tiltRollDegrees?: number;
  tiltPitchDegrees?: number;
}

export type AuxiliaryAction = 'trim-up' | 'trim-down' | 'flaps-up' | 'flaps-down' | 'gear-toggle' | 'spoilers-toggle'
  | 'view-left' | 'view-right' | 'view-up' | 'view-down'
  | 'view-center' | 'view-zoom-in' | 'view-zoom-out';

export type RecordingMode = 'simulator' | 'live' | 'historical' | 'physics' | 'external';
export interface PathReference {
  mode: 'live' | 'historical' | 'physics';
  session: number;
  issued: number;
  callsign: string;
  hex: string;
  target: LivePoint;
}
export type EngineSignal = 'engFlow' | 'engEgt' | 'engN1' | 'engRPM' | 'engPower' | 'engThrust' | 'engThrottle';
export type WheelSignal = 'wheelGround' | 'wheelX' | 'wheelAttachX' | 'wheelRadius' | 'wheelForce' | 'wheelDeploy';
export type IndexedSignal = `${EngineSignal | WheelSignal}${number}`;
export interface FlightTelemetry extends Partial<Record<IndexedSignal, number | null>> {
  routeCockpitAxisMask?:number|null;routeLinkedYokeRoll?:number|null;routeLinkedYokePitch?:number|null;
  routeLandingSwitchCount?:number|null;routeLandingSwitchMatched?:number|null;routeLandingBrightness?:number|null;routeNavBrightness?:number|null;routeTaxiBrightness?:number|null;
  routeTillerOwned?:number|null;routeTillerConflict?:number|null;routeTillerDemand?:number|null;routeTillerActual?:number|null;
  generatorNominalV?: number | null;
  maxCabinDifferentialPa?: number | null;
  windLayerM?: number | null;
  layerShearKt?: number | null;
  layerTurbulence?: number | null;
  engineCount?: number | null;
  gearRetractable?: number | null;
  gearSkids?: number | null;
  airDensity?: number | null;
  ambientPa?: number | null;
  windVerticalMs?: number | null;
  simRate?: number | null;
  liftN?: number | null;
  dragN?: number | null;
  sideN?: number | null;
  navLateralValid?: number | null;
  navVerticalValid?: number | null;
  navAidType?: number | null;
  localVx?: number | null;
  localAx?: number | null;
  localVy?: number | null;
  mslVelocityMps?: number | null;
  localAy?: number | null;
  localVz?: number | null;
  localAz?: number | null;
  rollMomentNm?: number | null;
  pitchMomentNm?: number | null;
  yawMomentNm?: number | null;

  windSpeedKnots?: number | null;
  windFromTrueDegrees?: number | null;
  routeFeatures?:number|null;
  routeLoaded?:number|null;
  routeFmsEpoch?:number|null;
  routeFmsStaging?:number|null;
  routeFmsReceived?:number|null;
  routeChecks?: number | null;
  incidentCatalog?:string|null;
  incidentAvailable?:number|null;
  incidentApplied?:number|null;
  incidentDirty?:number|null;
  routeFault?: number | null;
  routeControlFault?: number | null;
  routeFmsLegSync?: number | null;
  routeFmsRequestedLeg?:number|null;
  routeFmsFaultDetail?:number|null;
  routeFmsFaultIndex?:number|null;
  routeFmsFaultCount?:number|null;
  routeFmsFaultDestination?:number|null;
  routeFmsFaultFields?:number|null;
  routeFmsAltitudeEvents?:number|null;
  routeFmsAltitudeMismatchCount?:number|null;
  routeFmsVerticalBlocked?:number|null;
  routeFmsAltitudeIndex?:number|null;
  routeFmsAltitudeExpected?:number|null;
  routeFmsAltitudeActual?:number|null;
  routeFmsAltitudeDelta?:number|null;
  routeOwnershipFault?:number|null;
  routeTerrainAttempts?:number|null;
  routeTerrainMisses?:number|null;
  routeTerrainMissingMask?:number|null;
  routeClockReady?: number | null;
  routeClockCorrections?: number | null;
  routeBlockedCommands?: number | null;
  routeSimRateSet?: number | null;
  routeGroundRateSet?: number | null;
  routeSimTimeSec?: number | null;
  routeTrimReady?: number | null;
  routeTrimState?: number | null;
  routeTrimWrites?: number | null;
  routeControlExpected?: number | null;
  routeControlMatched?: number | null;
  routeReverseReady?:number|null;
  routeReverseState?:number|null;
  routeReverseDemand?:number|null;
  routeReverseHandle?:number|null;
  routeReverseAttempt?:number|null;
  routeReverseStowed?:number|null;
  routeReverseLeft?:number|null;
  routeReverseRight?:number|null;
  routeControlMismatch?: number | null;
  routeSystemsExpected?:number|null;
  routeSystemsMatched?:number|null;
  routeSystemsMismatch?:number|null;
  routeSystemsInhibited?:number|null;
  routeEnvironmentReady?: number | null;
  routeEnvironmentSet?: number | null;
  routeSceneryStatus?: number | null;
  routeMcpReady?: number | null;
  routeMcpStatus?: number | null;
  routeMcpSpeed?: number | null;
  routeMcpAltitude?: number | null;
  routeMcpHeading?: number | null;
  routeMcpVertical?: number | null;
  routeHold?: number | null;
  routeHoldCount?: number | null;
  routeWatchdogDetail?: number | null;
  routeStallWaitMs?: number | null;
  routeStallAgeMs?: number | null;
  routeStallMs?: number | null;
  routeStallWindowMs?: number | null;
  routeSceneryLoadAgeMs?: number | null;
  routeLoopGapMs?: number | null;
  routeCommandGapMs?: number | null;
  routeLoopWorkUs?: number | null;
  routeStaleCommands?: number | null;
  routeVertical?: number | null;
  routeRelease?: number | null;
  routeClearance?: number | null;
  routeDirector?:number|null;
  routeNavBits?:number|null;
  routeLeg?:number|null;
  routeCapability?:number|null;
  routeActive?:number|null;
  groundTrackTrue?:number|null;
  systemsCapability?:number|null;
  systemsApplied?:number|null;
  nativePathIssuedMs?: number | null;
  rollDegrees: number | null;
  pitchDegrees: number | null;
  headingDegrees: number | null;
  magneticHeadingDegrees: number | null;
  indicatedAirspeedKnots: number | null;
  pilotIasKt?:number|null;
  copilotIasKt?:number|null;
  standbyIasKt?:number|null;
  elevatorLeftDeg?:number|null;
  elevatorRightDeg?:number|null;
  aileronLeftDeg?:number|null;
  aileronRightDeg?:number|null;
  rudderDeflectionDeg?:number|null;
  pilotAltitudeFt?:number|null;
  pilotBaroInHg?:number|null;
  copilotAltitudeFt?:number|null;
  copilotBaroInHg?:number|null;
  standbyAltitudeFt?:number|null;
  standbyBaroInHg?:number|null;
  pilotPitchInstrumentDeg?:number|null;
  pilotRollInstrumentDeg?:number|null;
  copilotPitchInstrumentDeg?:number|null;
  copilotRollInstrumentDeg?:number|null;
  cgPercentMac?:number|null;
  regionRunwayFrictionCode?:number|null;
  speedVsoKnots: number | null;
  speedVsKnots: number | null;
  speedVfeKnots: number | null;
  speedVnoKnots: number | null;
  speedVneKnots: number | null;
  selectedAltitudeFeet: number | null;
  trueAirspeedKnots: number | null;
  groundSpeedKnots: number | null;
  altitudeFeet: number | null;
  aglFeet: number | null;
  verticalSpeedFpm: number | null;
  angleOfAttackDegrees: number | null;
  sideslipDegrees: number | null;
  rollRateDegreesPerSecond: number | null;
  pitchRateDegreesPerSecond: number | null;
  yawRateDegreesPerSecond: number | null;
  latitudeDegrees: number | null;
  longitudeDegrees: number | null;
  flightPathDegrees: number | null;
  machNumber: number | null;
  throttleRatio: number | null;
  flapRatio: number | null;
  // Lever request, actual deployment and configured positions are distinct.
  flapHandleRatio: number | null;
  flapDeployRatio: number | null;
  flapDetentCount: number | null;
  aircraftIcao: string | null;
  speedbrakeRatio: number | null;
  elevatorTrimRatio: number | null;
  gearHandleDown: number | null;
  gearDeploy0Ratio: number | null;
  gearDeploy1Ratio: number | null;
  gearDeploy2Ratio: number | null;
  autopilotServosOn: number | null;
  n1LeftPercent: number | null;
  n1RightPercent: number | null;
  // Readback, cockpit pilot input, and final merged controls are distinct.
  simJoystickRollRatio: number | null;
  simJoystickPitchRatio: number | null;
  cockpitYokeRollRatio: number | null;
  cockpitYokePitchRatio: number | null;
  effectiveRollRatio: number | null;
  effectivePitchRatio: number | null;
  rollOverrideState: number | null;
  pitchOverrideState: number | null;
  nativeCommandRollRatio: number | null;
  nativeCommandPitchRatio: number | null;
  rudderRatio: number | null;
  rudderOverrideState: number | null;
  leftBrakeRatio: number | null;
  rightBrakeRatio: number | null;
  wheelBrakeRatio: number | null;
  reverseHandleRatio: number | null;
  reverseActive: number | null;
  onGround: number | null;
  autothrottleOn: number | null;
  mouseYokeActive: number | null;
  mouseYokeHideAvailable: number | null;
  normalLoadG: number | null;
  outsideAirTempC: number | null;
  n2LeftPercent: number | null;
  n2RightPercent: number | null;
  egtLeftC: number | null;
  egtRightC: number | null;
  fuelFlowLeftKgS: number | null;
  fuelFlowRightKgS: number | null;
  oilPressureLeftPsi: number | null;
  oilPressureRightPsi: number | null;
  grossWeightKg: number | null;
  fuelWeightKg: number | null;
  engineRunningLeft: number | null;
  engineRunningRight: number | null;
  selectedHeadingDegrees: number | null;
  selectedVerticalSpeedFpm: number | null;
  flightDirectorMode: number | null;
  autopilotHeadingMode: number | null;
  autopilotAltitudeMode: number | null;
  autopilotNavMode: number | null;
  autopilotApproachMode: number | null;
  navDeviationDots: number | null;
  glideslopeDeviationDots: number | null;
  electricalBusVolts: number | null;
  batteryVolts: number | null;
  generatorLeftOn: number | null;
  generatorRightOn: number | null;
  hydraulicPressure1Raw: number | null;
  hydraulicPressure2Raw: number | null;
  hydraulicFluid1Ratio: number | null;
  cabinAltitudeFeet: number | null;
  cabinDifferentialPsi: number | null;
  cabinVerticalSpeedFpm: number | null;
  pitotHeatOn: number | null;
  wingAntiIceOn: number | null;
  wingIceRatio: number | null;
  nativeRiskScore: number | null;
  nativeFlightPhase?: number | null;
  nativeHandlingRisk?: number | null;
  nativePropulsionRisk?: number | null;
  nativeSystemsRisk?: number | null;
  nativeApproachRisk?: number | null;
  nativeAlertFlags: number | null;
  nativeEventCount: number | null;
  nativeAnalysisSamples: number | null;
  nativeIasTrendKtMin: number | null;
  nativeAltitudeTrendFpm: number | null;
  nativeBankRmsDegrees: number | null;
  // Native monotonic capture time and packet sequence; not UTC or simulator physics time.
  nativeSampleTimeUs?: number | null;
  nativeSampleSequence?: number | null;
  receivedAt: number | null;
}

// Reported by the C++ plugin. "none" means no ARM rejection was recorded.
export type NativeArmError =
  | 'none'
  | 'missing-roll-override' | 'missing-pitch-override'
  | 'missing-roll-input' | 'missing-pitch-input'
  | 'readonly-roll-override' | 'readonly-pitch-override'
  | 'readonly-roll-input' | 'readonly-pitch-input'
  | 'roll-override-busy' | 'pitch-override-busy' | 'autopilot-active';

// Native diagnostics are read-only and sampled from the X-Plane flight loop.
// feedbackRoundTripMs includes the telemetry reporting interval. It is NOT
// the one-way control or visual aircraft-response latency.
export interface NativeControlDiagnostics {
  loopHz: number | null;
  appliedFrames: number | null;
  skippedSequences: number | null;
  maximumInputGapMs: number | null;
  maximumApplyUs: number | null;
  controlAgeMs: number | null;
  lastAckSequence: number | null;
  feedbackRoundTripMs: number | null;
}

export interface FlightAdvisoryEvent {
  id: number;
  at: number;
  flag: number;
  event: 'raised' | 'cleared';
}

export interface NativeLinkDiagnostics {
  received: number;
  accepted: number;
  rejected: number;
  outOfOrder: number;
  sequenceGaps: number;
  foreign: number;
  sendErrors: number;
  maxArrivalGapMs: number;
  maxSourceGapMs: number;
  lastRejectReason: string | null;
  lastRejectAt: number | null;
}
export interface PhysicsFeedbackDiagnostics {
  discardedReorderedFrames?:number;
  isolatedContactFrames?:number;
  contactEvents?:{simGapMs?:number;sourceGapMs?:number;controlStepSec?:number;reason?:string;
    brakeRequest?:number;spoilerRequest?:number;brakes?:[number|null,number|null];spoiler?:number|null;
    pitch?:number|null;pitchRate?:number|null;aglFt?:number|null;mslVelocityMps?:number|null;
    gapMs:number;sourceUs:number|null;issuedMs:number|null;attempt:number|null;sequence:number|null;clock:number|null;ground:number|null;
    wheels:{layout:{nose:number;left:number;right:number};nose:boolean;left:boolean;right:boolean}|null;
    forces:(number|null)[];status:'isolated'|'candidate'|'expired'}[];
  dispatchFailure?:{message:string;stage:string|null;initialize:boolean;inputs:PilotInputs;ops:{engage:boolean;park:boolean;tow:number;moment:number}|null};
  callbackRecoveries?:number;
  callbackEvents?:{atMs:number;stage:string;action:string;reason?:string;observationRemainingMs?:number;heartbeatMs:number|null;ackAgeMs:number|null;
    nativeSourceUs?:number|null;receivedAt?:number|null;simClockSec?:number|null;serverTickGapMs?:number;
    previousLoopWorkUs?:number|null;sceneryLoadAgeMs?:number|null;
    simRate?:number|null;previousClockSec?:number|null;previousSequence?:number;anchorClockSec?:number;
    nativeWindowMs?:number|null;nativeWaitMs?:number|null;nativeCommandAgeMs?:number|null;wallGapMs:number;sourceGapMs:number|null;simGapMs:number|null;loopGapMs:number|null;sequence:number|null}[];
  fmsAltitudeHistory?:{atMs:number;stage:string;epoch:number|null;event:number;index:number;expectedFt:number;actualFt:number;deltaFt:number;blocked:boolean}[];
  peakHeartbeatAgeMs: number;
  peakAckAgeMs: number;
  maxFeedbackGapMs: number;
  degradedTicks: number;
  recoveries: number;
  events: { atMs: number; state: string; detail: string }[];
  nativeLinkStart?: NativeLinkDiagnostics;
  nativeLinkEnd?: NativeLinkDiagnostics;
  finalNativeFault?: string;
  finalNativeControlFault?: string;
  terminalNativeDetail?:Partial<Pick<FlightTelemetry,'nativeSampleSequence'|'nativeSampleTimeUs'|'receivedAt'|'routeSimTimeSec'|'routeLoopWorkUs'|'routeSceneryLoadAgeMs'|'routeWatchdogDetail'|'routeStallWaitMs'|'routeStallAgeMs'|'routeFault'|'routeControlFault'|'routeFmsRequestedLeg'|'routeFmsFaultDetail'|'routeFmsFaultIndex'|'routeFmsFaultCount'|'routeFmsFaultDestination'|'routeFmsFaultFields'|'routeOwnershipFault'|'routeFmsAltitudeEvents'|'routeFmsAltitudeMismatchCount'|'routeFmsVerticalBlocked'|'routeFmsAltitudeIndex'|'routeFmsAltitudeExpected'|'routeFmsAltitudeActual'|'routeFmsAltitudeDelta'>>;
  fmsAltitudeAudit?:Partial<Pick<FlightTelemetry,'routeFmsAltitudeEvents'|'routeFmsAltitudeMismatchCount'|'routeFmsVerticalBlocked'|'routeFmsAltitudeIndex'|'routeFmsAltitudeExpected'|'routeFmsAltitudeActual'|'routeFmsAltitudeDelta'>>;
  fmsLegPendingSamples?: number;
  fmsLegPendingSeconds?: number;
  maxFmsLegPendingSeconds?: number;
  peakNativeLoopGapMs?: number;
  peakNativeCommandGapMs?: number;
  peakNativeLoopWorkUs?: number;
  nativeHoldCount?: number;
  nativeStaleCommands?: number;
  stationaryKeepalives?: number;
  minActualSimRate?: number;
  maxActualSimRate?: number;
  finalSimRateSet?: number;
  finalGroundRateSet?: number;
  clockCorrections?: number;
  blockedCommands?: number;
  simulatedSeconds?: number;
  clockClampedSteps?: number;
  clockGapAttempts?:number;
  clockGapRecoveries?:number;
  clockGapSkippedSeconds?:number;
  maxRecoveredClockGapMs?:number;
  mcpSamples?: number;
  mcpVerifiedSamples?: number;
  mcpLastStatus?: number;
  mcpLast?: { speed: number | null; altitude: number | null; heading: number | null; vertical: number | null };
}
export interface SimulatorStatus {
  nativeLinkDiagnostics?: NativeLinkDiagnostics;
  livePlugin?: LivePlugin | null;
  transport?: 'udp' | 'native';
  nativeArmed?: boolean | null;
  nativeArmError?: NativeArmError | null;
  nativeDiagnostics?: NativeControlDiagnostics | null;
  advisoryEvents?: FlightAdvisoryEvent[];
  simPaused?: boolean | null;
  nativeInterrupted?: boolean | null;
  pauseOwned?: boolean | null;
  reachable: boolean;
  outputEnabled: boolean;
  host: string;
  port: number;
  telemetry: FlightTelemetry;
  telemetryFresh: boolean;
  lastHeartbeatAgeMs: number | null;
  receivedFields: number;
  subscribedFields: number;
}

export interface ControlMonitor {
  framesAccepted: number;
  lastFrameAgeMs: number | null;
  timeoutMs: number;
  inputRoll: number | null;
  inputPitch: number | null;
  tiltRollDegrees: number | null;
  tiltPitchDegrees: number | null;
  sensorRateHz: number | null;
  inputRateHz: number;
  lastAction: string | null;
  lastActionAt: number | null;
  throttleCommand: number | null;
  rudderCommand?: number | null;
  brakeCommand?: number | null;
  reverseCommand?: number | null;
}

export type ControlPhase = 'idle' | 'preview' | 'pending' | 'active' | 'unverified';

export interface RecordingStatus {
  active: boolean;
  samples: number;
  elapsedSeconds: number;
  maxBankDegrees: number | null;
  maxAbsoluteVerticalSpeedFpm: number | null;
  maxIasKnots: number | null;
  approachSamples: number;
  approachStabilityPercent: number | null;
  meanFeedbackRoundTripMs: number | null;
}
export interface ServerStatus {
  liveFlight?: LiveFlightStatus;
  controlPhase: ControlPhase;
  armed: boolean;
  ownedByYou: boolean;
  simulator: SimulatorStatus;
  control: ControlMonitor;
  recording?: RecordingStatus;
}

export interface SocketMessage<T = unknown> {
  event: string;
  data: T;
}

export interface ArmRequest { pairingCode: string }
export interface ServerNotice { message: string; severity: 'info' | 'error' }

// Incremental IEEE CRC-32 over canonical UTF-8 JSONL bytes. Corruption check,
// not a cryptographic authenticity signature.
const archiveCrcTable = Uint32Array.from({length:256},(_,i)=>{
  let c=i;for(let j=0;j<8;j++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0;
});
export function archiveCrcUpdate(state:number,text:string):number{
  let c=state>>>0;
  for(const b of new TextEncoder().encode(text))c=archiveCrcTable[(c^b)&255]^(c>>>8);
  return c>>>0;
}
export function archiveCrcHex(state:number):string{return ((state^0xffffffff)>>>0).toString(16).padStart(8,'0');}

// Live Flight always uses SI units and UTC milliseconds at the bridge boundary.
export interface HistoricalWeather {
  at: number;
  qnh: number;
  seaC: number;
  cloud: number;
  rain: number;
  // Meteorological wind from true north, at surface and pressure levels.
  winds: {speed:number; direction:number}[];
}
export interface FlightLeg {
  plannedMission?:boolean;
  missionAlternate?:{runway:string;distanceM:number;phaseDistances?:FuelPhaseDistances};
  recoveryRunways?:RouteRunway[];
  recorder?:{samples:number;maxGapSec:number;columns:string[]};
  scenarioId?:string;
  surface?:SurfacePlan;
  runwayExit?:RunwayExitPlan;
  runwayExitError?:string;
  surfaceOptions?: { outbound?: SurfaceLeg; inbound?: SurfaceLeg; alternatives?: SurfaceLeg[]; departureError?: string; arrivalError?: string };
  sceneryCoverage?: { checked: number; missing: string[]; scope: string };
  surfaceError?:string;
  fms?:RouteFix[];
  plan?:RoutePlan;
  planError?:string;
  route?:FlightRoute;
  landing?:LandingReview;
  id: string;
  callsign: string;
  registration: string;
  hex: string;
  start: number;
  end: number;
  count: number;
  ground: boolean;
  barometric: boolean;
  preview: LivePoint[];
}
export interface FlightHistory { planRequestId?:string; legs: FlightLeg[]; error?: string }
export interface ReplayStatus {
  plannedMission?:boolean;
  physics?:boolean;
  progress?:RouteProgress;
  id: string;
  start: number;
  end: number;
  rate: number;
  paused: boolean;
  weather: boolean;
}
export interface LivePoint {
  recorded?:Record<string,number>;
  systems?:AircraftSystems;
  ground?: boolean;
  terrain?: number;
  heading?: number;
  pitch?: number;
  roll?: number;
  rate?: number;
  weather?: HistoricalWeather;
  at: number;
  lat: number;
  lon: number;
  mslM: number;
  speedMps: number;
  climbMps: number;
  track: number;
}
export interface LiveAircraft extends LivePoint {
  hex: string;
  callsign: string;
  registration: string;
}
export interface LivePlugin {
  replay?: boolean;
  weather?: boolean;
  stockB738: boolean;
  session: number;
  state: 'ready' | 'busy' | 'unsupported' | 'placing' | 'tracking' | 'stopped' | 'failed';
}
export function playerProfile(sim: SimulatorStatus) {
  const plugin = sim.livePlugin;
  const name='Laminar Research 737-800';
  return {name,issue:sim.telemetry.aircraftIcao==='B738' && plugin?.stockB738 ? '' :
    'Load the Laminar Research 737-800 (B738) and check the installed plugin.'};
}

export interface FlightQualityPhase {
  samples:number; seconds:number; maxPitchRate:number; maxRollRate:number; maxYawRate:number;
  maxAngularAcceleration:number; maxNormalG:number|null; maxNormalJerkGPerSec:number|null;
  maxPitchTrackingError:number; maxBankTrackingError:number; maxIasError:number;
  maxGlideErrorM:number|null; maxLateralM:number|null; controlReversals:number; continuityBreaks:number;
}
export interface ResponseFit {
  status:'insufficient'|'low-excitation'|'ill-conditioned'|'rejected'|'observed-fit';
  trainSamples:number;validationSamples:number;trainSeconds:number;validationSeconds:number;
  validationRmse?:number;validationR2?:number;minPivot?:number;
  coefficients?:{bias:number;input:number;rate:number;angle:number};
}
export interface CoupledFit {
 status:'insufficient'|'ill-conditioned'|'rejected'|'observed-fit';
 trainSamples:number;validationSamples:number;trainSeconds:number;validationSeconds:number;
 minPivot?:number;validation?:{axis:string;rmse:number;r2:number|null}[];coefficients?:number[][];
 reference?:number[]; predictorMin?:number[]; predictorMax?:number[];
 nonlinear?:CoupledFit & {predictors:string[]};preferred?:'linear'|'nonlinear'|'unverified';
}
export interface CoupledResponse {
 method:string;predictors:string[];outputs:string[];acceptedPairs:number;rejectedSamples:number;continuityBreaks:number;regimes:Record<string,CoupledFit>;
}
export interface GainScreen {
 status:'unverified'|'no-robust-candidate'|'retain-baseline'|'candidate';
 baseline:{p:number;d:number};candidate?:{p:number;d:number};cases:number;scope:string;
 baselineScore?:{cost:number;peakRate:number;tailError:number;passed:boolean};candidateScore?:{cost:number;peakRate:number;tailError:number;passed:boolean};
}
export interface ResponseIdentification {
 gainScreening?:Record<string,{pitch:GainScreen;roll:GainScreen}>;
 coupled?:CoupledResponse;
  method:string;acceptedPairs:number;rejectedSamples:number;continuityBreaks:number;
  regimes:Record<string,{pitch:ResponseFit;roll:ResponseFit;yaw:ResponseFit}>;
}
export interface LandingQualification {status:'pass'|'fail'|'unverified';failures:string[];missing:string[];scope:string;}
export interface ControlReadbackChannel {
 requested:number; matched:number; mismatched:number; unavailable:number;
}
export interface ControlReadbackEvidence {
 samples:number; missingSamples:number; invalidSamples:number;
 firstClock:number|null; lastClock:number|null;
 channels:Record<string,ControlReadbackChannel>;
}
export interface AirDataState {
  state:'unavailable'|'consistent'|'isolated'|'ambiguous';
  armed:boolean; selectedKt:number|null; isolated:string[]; unavailable:string[];
  readings:Record<string,number|null>; physicsReferenceKt:number|null;
  confirmed?:string[]; commonMode?:boolean; instrumented?:boolean; fresh?:boolean; continuityBreaks?:number;
  altitude?:InstrumentConsensus; attitude?:{state:'consistent'|'ambiguous'|'unavailable';pitchDifference:number|null;rollDifference:number|null};
}
export interface InstrumentConsensus {
 state:'unavailable'|'consistent'|'isolated'|'ambiguous';
 selected:number|null; isolated:string[]; unavailable:string[]; confirmed:string[]; commonMode:boolean;
}
export interface HandlingEvidence {
  samples:number; continuousSeconds:number; continuityBreaks:number; invalidSamples:number;
  phases:Record<string,{samples:number;seconds:number;maxRate:number;maxAcceleration:number;maxAttitudeStep:number;maxCommandSlew:number;maxJerk:number;transitions:number;measuredSamples:number;missingReadback:number;maxMeasuredSlew:number;ownershipTransitions:number;violations:string[]}>;
  verdict:LandingQualification;
}
export interface PerformanceObservation {
 clock:number; stage:string; massKg:number; cgMac:number|null; iasKt:number; altitudeFt:number; density:number|null;
 flap:number; throttle:number|null; thrustN:number|null; trim:number|null; fuelFlowKgS:number|null;
 groundSpeedMps:number; ground:boolean; distanceM:number;
 pitchRateDegS?:number|null; rollRateDegS?:number|null; verticalSpeedFpm?:number|null; bothEnginesRunning?:boolean;
}
export interface PerformanceTrace {
 version:1; samples:PerformanceObservation[]; rejected:number; gaps:number; truncated:boolean;
}
export type FuelPhase='taxi'|'climb'|'cruise'|'descent'|'approach';
export type FuelPhaseDistances=Record<Exclude<FuelPhase,'taxi'>,number>;
export interface FuelMissionEvidence {
 initial:FuelPlan; final:FuelPlan; initialTankKg:number|null; finalTankKg:number|null;
 flowBurnKg:number; tankBurnKg:number|null; phaseBurnKg:Record<FuelPhase,number>;
 phaseSeconds:Record<FuelPhase,number>; samples:number; gaps:number; invalid:number; refuel:boolean;
 verdict:LandingQualification;
}
export interface FuelPlan {
 scope:string; status:'unverified'|'adequate'|'below-plan';
 taxiKg:number; tripKg:number; contingencyKg:number; alternateKg:number|null; reserveKg:number; requiredKg:number|null;
 phaseKg?:Record<FuelPhase,number>; alternatePhaseKg?:Record<Exclude<FuelPhase,'taxi'>,number>; modelCoverage?:FuelPhase[];
 inputCoverage?:{mass:boolean;wind:boolean};
 availableKg:number|null; estimatedArrivalKg:number|null; model:'experimental-default'|'observed-phase';
}
export interface RunwayMeasurement {
  runway:string; runwayLengthM:number; massKg:number|null; density:number|null;
  regionFrictionCode:number|null; headwindKt:number|null; startSpeedMps:number; endSpeedMps:number;
  distanceM:number; elapsedSeconds:number; startClock:number; endClock:number;
}
export interface RunwayEvidence {
 takeoff?:RunwayMeasurement; landing?:RunwayMeasurement; continuityBreaks:number; rejected:number;
}
export interface WeatherQuality {
 samples:number; seconds:number; invalidSamples:number; continuityBreaks:number;
 minHeadwindKt:number|null; maxHeadwindKt:number|null; minCrosswindKt:number|null; maxCrosswindKt:number|null;
 maxWindVectorRateKtS:number; maxIasErrorKt:number; maxSinkFpm:number;
 disturbance?:{triggerClock:number;minAglFt:number;positiveClimbSeconds:number;rejoined:boolean;continuousSeconds:number;gaps:number};
 verdict:LandingQualification;
}
export interface SubsystemEvidence {
 samples:number; unavailableSamples:number; invalidSamples:number; inhibitedSamples:number;
 channels:Record<string,ControlReadbackChannel>;
}
export interface GainTrialRatio {pitchP:number;pitchD:number;rollP:number;rollD:number}
export interface GainTrialProfile {
 kind:'xplane12-gain-trial-v1'; sourceCommit:string; regime:string; ratio:GainTrialRatio;
 trainingSessions:number[]; validationSessions:number[];
}
export interface GainTrialEvidence {
 profile:GainTrialProfile; activeSeconds:number; eligibleSeconds:number; transitions:number;
 status:'not-exercised'|'exercised'|'aborted'; abortReason?:string;
 maxPitchError:number; maxBankError:number; maxIasError:number; maxBodyRate:number;
}
export type AuthorityAxis='pitch'|'roll'|'yaw';
export interface AxisAuthority {
 status:'unknown'|'nominal'|'reduced'|'lost';
 regime:string|null; ratio:number|null; surfaceRatio:number|null; angularRatio:number|null;
 baselineSamples:number; samples:number; confidence:'unverified'|'observed';
 reason:string;
}
export interface ControlAuthority {
 axes:Record<AuthorityAxis,AxisAuthority>; acceptedSamples:number; rejectedSamples:number; gaps:number;
}
export interface FaultControlState {
 mode:'normal'|'sensor-degraded'|'limited-control'|'stop-required';
 reasons:string[]; bankScale:number; climbScale:number; pitchGain:number; rollGain:number; yawGain:number;
 freezeIntegrators:boolean; releaseAP:boolean; transitions:number;
}
export interface FaultControlEvidence {
 terminalClock?:number;
 latest:FaultControlState; samples:number; modeSeconds:Record<string,number>; events:{clock:number;mode:FaultControlState['mode'];reasons:string[]}[];
}
export interface SensorIntegrityEvidence {
 samples:number; airborneSamples:number; armedSamples:number; events:{clock:number;ias:AirDataState['state'];isolated:string[];confirmed:string[];commonMode:boolean;altitude:InstrumentConsensus['state'];altitudeConfirmed:string[];altitudeIsolated:string[];attitude:'consistent'|'ambiguous'|'unavailable'}[];
}
export interface HealthContinuityEvidence {
 samples:number; gaps:number; massMeasured:number; massFallback:number; massRejected:number; massViolations:number;
 channels:Record<string,{confirmed:number;missingWhileConfirmed:number;lostLatch:number;recoveredAfterMissing:number}>;
}
export interface RuntimeFileIdentity {sourceCommit:string;manifestSha256:string;installedPluginSha256:string;protocol:7}
// Raw simulator observations for independent LD-12 review. Controller
// requests and native sensor readbacks are deliberately separate.
export interface DerotationSupport {add:number;extra:number;ease:number;brakeRelief:number}
export interface LandingRolloutSample {
 derotation?:DerotationSupport;
 localVy?:number|null;mslM?:number|null;mslVelocityMps?:number|null;
 motionControl?:Pick<FlareControllerEvidence,'controllerState'|'verticalSource'|'verifiedVy'|'limitedPitchCommand'|'requestSynchronized'|'runwayRoomSec'>;
 runwayLengthM?:number|null;
 approachPrecision?:{entry?:{height:number;excess:number;travel:number;projectedAlongM:number};courseTrimDeg?:number;verifiedVy?:number|null;correctionMps:number;trimKt:number;projectedM:number|null};
 attempt?:number;
 exitGuidance?:ExitGuidanceEvidence;
 handoverDwellSeconds?:number;
 clock:number|null;sequence:number|null;stage:string;ground:number|null;active:number|null;hold:number|null;checks:number|null;
 wheels:{layout:{nose:number;left:number;right:number};nose:boolean;left:boolean;right:boolean}|null;
 wheelObservation?:{reason:string;source:string|null;raw:{radius:(number|null)[];tireX:(number|null)[];attachX:(number|null)[];deploy:(number|null)[];ground:(number|null)[]}};
 speedKt:number|null;sinkFpm:number|null;pitchDeg:number|null;bankDeg:number|null;pitchRate:number|null;normalG:number|null;
 latitude?:number|null;longitude?:number|null;
 pitchRequest:number|null;pitchReadback:number|null;throttleRequest:number|null;throttleReadback:number|null;
 // Optional for historical reports. Raw measured configuration, never inferred.
 wheelForceN?:(number|null)[];
 flareContext?:{aglFt:number|null;iasKt:number|null;massKg:number|null;cgMac:number|null;flapRatio:number|null;density:number|null;aoaDeg:number|null;targetIasKt:number|null;referenceKt?:number|null};
 forwardThrottleReadback?:number|null;reversePhase?:'waiting'|'deploying'|'deployed'|'stowing'|'stowed'|'blocked';
 brakeRequest:number|null;brakeLeft:number|null;brakeRight:number|null;spoilerRequest:number|null;spoilerReadback:number|null;
 expected:number|null;matched:number|null;mismatch:number|null;
 reverseSource?:{sourceUs:number|null;issuedMs:number|null;attempt:number|null;ackRequest:number|null;ackAttempt:number|null};
 engineThrustN?:[number|null,number|null];
 reverseHandle?:number|null;
 reverseRequest:number|null;reverseDemand:number|null;reverseReady:number|null;reverseState:number|null;reverseStowed:number|null;reverseLeft:number|null;reverseRight:number|null;
 targetSinkFpm:number|null;targetPitch:number|null;decelEstimateMps2:number|null;targetDecelMps2:number|null;predictedStopMarginM:number|null;runwayRemainingM:number|null;
}
export interface LandingTransitionDecision {
 clock:number|null;alongM:number;lateralM:number;runwayLengthM:number;aglM:number;sinkMps:number;speedMps:number;flareSeconds:number;
 projectedContactM:number|null;projectedReserveM:number|null;contactSeconds:number|null;window:'within-window'|'outside-window'|'unverified';
 outcome:'continue'|'go-around'|'recovering'|'recovery-contact'|'recovery-airborne'|'touchdown'|'rejected-contact';reasons:string[];
 attempt?:number;
 performance?:{budgetAssessment?:{status:'unverified'|'feasible'|'constrained'|'infeasible';thresholdReserveM:number|null;referenceFloorKt:number|null;ceilingConflict:boolean};actualReserveM?:number;decel:number;touchdownBudgetM:number;speedBudgetMps:number;short:boolean;degradedSurface:boolean;retryLevel:number;trendContactM:number|null;trendReserveM:number|null;trendSeconds:number|null;sinkAcceleration:number|null;surfaceObserved?:boolean;trendSpeedMps?:number|null;watchdogSeconds?:number|null;limitingReserveM?:number|null;limitingBasis?:'constant'|'trend'|'unverified';trendObserved?:boolean;closure?:{motionRoomSec?:number;rateStation?:number;span:number;terrainDown:number;mslDown:number;sdkDown:number;seconds:number;station:number;spent:number};forecastAssessment?:{mode:'within'|'outside'|'unverified';unsafe:('constant'|'trend')[];uncertain:('constant'|'trend')[];disagreement:boolean;nearGroundConflict:boolean}};
 approachGuard?:{revision:'approach-observation-1';mode:'stable'|'correcting'|'settling'|'go-around';seconds:number;limitSeconds:number;reasons:string[]};
}
export interface LandingTransitionFrame {
 mslM?:number|null;mslVelocityMps?:number|null;localVy?:number|null;
 clock:number|null;sequence:number|null;stage:string;reason:string|null;decision:LandingTransitionDecision|null;ground:number|null;aglFt:number|null;sinkFpm:number|null;speedKt:number|null;pitchDeg:number|null;bankDeg:number|null;normalG:number|null;latitude:number|null;longitude:number|null;pitchRate:number|null;pitchReadback:number|null;throttleReadback:number|null;spoilerReadback:number|null;brakeLeft:number|null;brakeRight:number|null;reverseDemand:number|null;reverseStowed:number|null;wheels:LandingRolloutSample['wheels'];
}
export interface LandingTransitionEvidence {revision:'ld-r12-18-1';samples:LandingTransitionFrame[];overflow:boolean;rejected?:LandingTransitionFrame;}
export interface LandingRolloutTerminal {
 session:number|null;fresh:boolean;state:string|null;paused:boolean;active:number|null;checks:number|null;fault:number|null;ground:number|null;speedKt:number|null;
 latitude?:number|null;longitude?:number|null;
 reverseHandle?:number|null;
 ap:number|null;autothrottle:number|null;reverseReady:number|null;reverseStowed:number|null;reverseLeft:number|null;reverseRight:number|null;
 wheels:LandingRolloutSample['wheels'];
}
export interface LandingRolloutEvidence {
 revision:'ld12-1'|'ld12-2';samples:LandingRolloutSample[];overflow:boolean;terminal?:LandingRolloutTerminal;
}
export interface GroundMotionSample {
 sourceUs?:number|null;issuedMs?:number|null;
 clock:number|null;sequence:number|null;stage:string;ground:number|null;active:number|null;hold:number|null;checks:number|null;
 speedKt:number|null;pitch:number|null;roll:number|null;heading:number|null;pitchRate:number|null;rollRate:number|null;yawRate:number|null;normalG:number|null;lateralM:number|null;
 yawRequest:number|null;pitchRequest:number|null;rollRequest:number|null;throttleRequest:number|null;brakeRequest:number|null;reverseRequest:number|null;
 rudder:number|null;pitchReadback:number|null;rollReadback:number|null;throttleReadback:number|null;brakeLeft:number|null;brakeRight:number|null;reverseDemand:number|null;reverseStowed:number|null;reverseLeft:number|null;reverseRight:number|null;reverseHandle:number|null;
 wheels:LandingRolloutSample['wheels'];tow:number|null;moment:number|null;
}
export interface GroundMotionEvidence {revision:'ld-r46-50-1'|'ground-motion-2';samples:GroundMotionSample[];overflow:boolean;}
export interface RecoveryFlightFrame {
 fms?:{epoch:number|null;staging:number|null;received:number|null;loaded:number|null;leg:number|null;director:number|null;servos:number|null;throttle:number|null};
 runway?:RouteRunway;trackTrue?:number|null;mslM?:number|null;
 contactDetails?:{tireX:(number|null)[];attachX:(number|null)[];deploy:(number|null)[];gear:(number|null)[];pitch:number|null;bank:number|null;heading:number|null;ias:number|null;mass:number|null;vso:number|null;friction:number|null;spoiler:number|null;brakeLeft:number|null;brakeRight:number|null;engineLeft:number|null;engineRight:number|null;controlFault:number|null};
 attempt:number;stage:string;clock:number|null;sequence:number|null;sourceUs:number|null;issuedMs:number|null;epoch:number|null;ackEpoch:number|null;ackReverse:number|null;
 active:number|null;hold:number|null;checks:number|null;fault:number|null;ground:number|null;aglFt:number|null;sinkFpm:number|null;speedKt:number|null;lat:number|null;lon:number|null;clearance:number|null;scenery:number|null;
 reverseDemand:number|null;reverseStowed:number|null;reverseLeft:number|null;reverseRight:number|null;wheelRadius:(number|null)[];wheelGround:(number|null)[];
}
export interface RecoveryFlightEvidence {revision:'recovery-flight-1';samples:RecoveryFlightFrame[];overflow:boolean;}
export interface ContactPredictionCalibration {
 status:'measured'|'unavailable';reason:string;attempt:number|null;actualStationM:number|null;actualClock:number|null;contactBracketSeconds:number|null;constant:{samples:number;meanErrorM:number|null;meanAbsoluteErrorM:number|null;maxAbsoluteErrorM:number|null;meanTimeErrorSeconds:number|null};trend:{samples:number;meanErrorM:number|null;meanAbsoluteErrorM:number|null;maxAbsoluteErrorM:number|null;meanTimeErrorSeconds:number|null};
}
export interface FlightQuality {
 contactPredictionCalibration?:ContactPredictionCalibration;
 recoveryFlightEvidence?:RecoveryFlightEvidence;
 recoveryFlightQualification?:LandingQualification;
 abandonedLandingSummaries?:{attempt:number;phases:Record<string,FlightQualityPhase>;touchdown?:FlightQuality['touchdown'];gearEvidence?:FlightQuality['gearEvidence'];routeTouchdown?:FlightEvidence['touchdown'];derotationSeconds?:number;derotationSource?:FlightQuality['derotationSource']}[];
 landingAttemptAudit?:{attempts:{attempt:number;samples:number;firstClock:number|null;lastClock:number|null;outcome:'abandoned'|'terminal'}[];goArounds:number};
 cockpitIntegration?:{samples:number;axisMask:number|null;linkedYokeSamples:number;maxLinkedYokeRoll:number;maxLinkedYokePitch:number;landingArraySamples:number;landingArrayMatchedSamples:number;brightnessSamples:number;maxLandingBrightness:number;tillerOwnedSamples:number;tillerConflictSamples:number;maxTillerDemandDeg:number;actualTillerSamples?:number;maxActualTillerDeg?:number};
 healthContinuity?:HealthContinuityEvidence;
 fuelMission?:FuelMissionEvidence;
 sensorIntegrity?:SensorIntegrityEvidence;
 ftcRevision?:'observed-ftc-1';
 faultControl?:FaultControlEvidence;
 controlAuthority?:{latest:ControlAuthority;samples:number;events:{clock:number;axis:AuthorityAxis;status:AxisAuthority['status'];ratio:number|null;confidence?:AxisAuthority['confidence'];surfaceRatio?:number|null;angularRatio?:number|null;baselineSamples?:number;samples?:number}[]};
 subsystemManagement?:SubsystemEvidence;
 weatherQuality?:WeatherQuality;
 runwayPerformance?:RunwayEvidence;
 performanceTrace?:PerformanceTrace;
 fuelPlan?:{initial:FuelPlan;latest:FuelPlan;observedBurnKg:number|null};
  handling?:HandlingEvidence;
  airData?:{samples:number;armedSamples:number;isolatedSamples:number;ambiguousSamples:number;latest:AirDataState;events:{clock:number;state:AirDataState['state'];isolated:string[]}[]};
 controlReadback?:ControlReadbackEvidence;
  landingControlRevision?:'flare-response-3'|'flare-response-4'|'flare-response-5'|'flare-response-6'|'flare-response-7'|'flare-response-8'|'flare-response-9'|'flare-response-10'|'flare-response-11'|'flare-response-12'|'flare-response-13'|'flare-response-14'|'flare-response-15'|'flare-response-16'|'flare-response-17'|'flare-response-18'|'flare-response-19'|'flare-response-20'|'flare-response-21'|'flare-response-22'|'flare-response-23'|'flare-response-24'|'flare-response-25'|'flare-response-26'|'flare-response-27'|'flare-response-28'|'flare-response-29';
  groundMotionEvidence?:GroundMotionEvidence;
  groundMotionQualification?:LandingQualification;
  groundMotionMetrics?:Record<string,{samples:number;seconds:number;maxPitchRate:number;maxRollRate:number;maxYawRate:number;maxNormalJerk:number;maxSpeedAcceleration:number;maxFilteredLongitudinalJerk:number;maxYawCommandSlew:number;maxBrakeCommandSlew:number;maxThrottleCommandSlew:number;maxCrossTrackM:number}>;
  reverseThrustEvidence?:{samples:number;observedSeconds:number;peakDifferenceN:number;peakRelativeDifference:number;source:string};
  wheelContactLoads?:Partial<Record<'left'|'right'|'nose',{clock:number;bracketMs:number;forceN:number;normalG:number;pitchRateDegS:number;peakAbsForceN:number;peakNormalG:number;peakAbsPitchRateDegS:number;samples:number;observedSeconds:number}>>;
  landingRolloutEvidence?:LandingRolloutEvidence;
  landingTransitionEvidence?:LandingTransitionEvidence;
  landingRolloutQualification?:LandingQualification;
  motionCoverage?:{frames:number;verifiedFrames:number;activeFrames:number;sdkFrames:number;
    activeFraction:number;longestFallbackSeconds:number;required:boolean;contradictions:number;preContactMps:number|null};
  landingPrecision?:{
    rawLocalFpm?:number|null;
    verticalFpm?:number|null;mainPitchDeg?:number;peakImpactG?:number;levelSeconds?:number|null;
    stationM:number;zoneEndM:number;aimM:number;offsetM:number;inTargetBand:boolean;
    maxNoseDownDegS:number;maxPitchDropHalfSec:number;noseContactRateDegS:number;peakTrackingErrorDeg:number;saturatedSeconds:number;
  };
  rolloutAudit?:{samples:number;reverseRequestedSamples:number;bothDeployedSamples:number;reverseInhibitedSamples:number;minStopMarginM:number|null;peakDecelMps2:number;stationaryVerified:boolean;lastReverseState:number|null;lastReverseStowed:number|null};
  landingTrace?:{clock:number;stage:string;aglFt:number|null;sinkFpm:number|null;iasKt:number|null;pitchDeg:number|null;pitchRate:number|null;angleOfAttack:number|null;targetPitch:number|null;targetSinkFpm:number|null;pitchCommand:number|null;pitchReadback:number|null;throttleCommand:number|null;throttleReadback:number|null;normalG:number|null;ground:boolean;flareController?:FlareControllerEvidence}[];
 aircraftHealth?:{latest:AircraftHealth;samples:number;observedSamples:number;events:{clock:number;flags:string[]}[]};
  controllerEvidenceVersion?:string;
  disturbanceRecovery?:{triggerClock:number;triggerAglFt:number|null;minAglFt:number|null;minIasKt:number|null;maxClimbFpm:number|null;positiveClimbSeconds:number;continuousSeconds:number;continuityBreaks:number;rejoined:boolean};
  observedEnvironment?:{finalSamples:number;minCrosswindKt:number;maxCrosswindKt:number;minHeadwindKt:number;maxHeadwindKt:number;minWeightKg:number|null;maxWeightKg:number|null};
  bounceRecovery?:boolean;
  landingQualification?:LandingQualification;
  responseIdentification?:ResponseIdentification;
  phases:Record<string,FlightQualityPhase>;
  touchdown?:{pitchDeg:number;bankDeg:number;headingErrorDeg:number;sinkFpm:number;normalG:number|null};
  derotationSeconds?:number;
  derotationSource?:'pitch proxy'|'wheel contact';
  gearEvidence?: { layout:{nose:number;left:number;right:number}; mainContactSeconds?:number; bothMainContactSeconds?:number; noseContactSeconds?:number; bracketMs?:number; noseRecontacts?:number; bounces:number; continuityBreaks:number; noseFirst:boolean };
  trim?:{samples:number;minRatio:number;maxRatio:number;verifiedWrites:number;fault:boolean};
  warnings:string[];
}
export interface MissionExecutionEvidence {
 plan:MissionPlanEvidence; samples:number; airborneSamples:number; coveredM:number; maxDistanceM:number; continuityBreaks:number; missingProbeSamples:number; offCorridorSamples:number; lowTerrainSamples:number; replanDetected:boolean; stages:string[];
 publishedFixPassages?:{key:string;clock:number;distanceM:number;lat:number;lon:number;altFt:number;iasKt:number}[];
 verdict:LandingQualification;
}
export interface FlightEvidence {
 recoveryInterruption?:{leg:number;attempt:number;fuelKg:number|null;flowKgS:number|null;limitSeconds:number;epoch:number|null;fmsEpoch:number|null;fmsStaging:number|null;fmsReceived:number|null;cause:string};
 terminalInterruption?:{category:'recovery-unavailable'|'rejected-contact'|'feedback-loss'|'control-fault'|'other';stage:string;attempt:number;reason:string};
 runtimeIdentity?:{start:RuntimeFileIdentity|null;end?:RuntimeFileIdentity|null};
 missionExecution?:MissionExecutionEvidence;
 sourceCommit?:string;
 gainTrial?:GainTrialEvidence;
  plannedMission?:boolean;
  missionProfile?:'geometry-based'|'published-procedures'|'historical-reference';
  incident?:IncidentReport;
  flightQuality?:FlightQuality;
  feedbackDiagnostics?: PhysicsFeedbackDiagnostics;
  playerModel?: string;
  session:number;
  callsign:string;
  departure:string;
  arrival:string;
  started:number;
  ended:number;
  message:string;
  completed:boolean;
  samples:number;
  maxAckMs:number;
  ground:boolean;
  parking:boolean;
  originalArrival?:string;
  recoveryFms?:{attempt:number;count:number;started:number;confirmed?:number;leg?:number}[];
  normalRecovery?:{revision:'normal-recovery-1';attempts:number;decisions:{attempt:number;at:number;action:'Retry'|'Runway change'|'Divert';reason:string;from:string;selected:string;candidates:import('./incidents').RecoveryDecision['candidates']}[];fmsOriginalOnly:boolean};
  surfaceMode?: 'runway-to-runway' | 'runway-to-gate' | 'gate-to-runway' | 'gate-to-gate' | 'runway-to-exit' | 'runway-to-pilot';
  manualHandover?:{runway:RouteRunway;position?:SurfacePoint;speedKt?:number;handoverRequested?:boolean;handoverAttempts?:number;handoverLastIssuedMs?:number;handoverDispatchErrors?:number;terminalPosition?:SurfacePoint};
  runwayExit?:{guidanceRevision?:'exit-profile-1';runways:RouteRunway[];position?:SurfacePoint;path?:SurfacePoint[];exit?:string;handoverRequested?:boolean;handoverAttempts?:number;handoverLastIssuedMs?:number;handoverDispatchErrors?:number;terminalPosition?:SurfacePoint};
  pilotHandoverConfirmed?:boolean;
  arrivalGate?: string;
  taxiSamples?: number;
  maxTaxiSpeedKt?: number;
  sceneryCoverage?: FlightLeg['sceneryCoverage'];
  weatherSource?: 'historical' | 'simulator';
  historicalClock?: { day: number; seconds: number };
  environmentVerified?: boolean;
  sceneryDrySamples?: number;
  sceneryWetSamples?: number;
  sceneryMissingSamples?: number;
  fmsExpected:number;
  verified:boolean;
  nativeRequested:boolean;
  nativeSeconds:number;
  nativeRelease?:string;
  approachCount:number;
  touchdown?:{along:number; lateral:number; intervalMs:number; sinkFpm:number};
  terrainSamples:number;
  minProjectedM?:number;
  stages:{name:string; time:number}[];
  gaps:string[];
  /** Composite controller termination/release acknowledgement; does not imply stationary aircraft. */
  stopConfirmed:boolean;
  terminalMotion?:{state:'stationary-on-ground'|'moving-on-ground'|'airborne'|'unverified';groundSpeedKt:number|null;paused:boolean|null};
  /** Independent observations; the composite stop gate remains mandatory. */
  pauseReleaseConfirmed?:boolean;
  reverseStowConfirmed?:boolean;
}
export interface LiveFlightStatus {
  /** Reuse only a report delivered to this paired socket for this session. */
  evidenceSession?:number;
  evidence?:FlightEvidence;
  replay?: ReplayStatus;
  phase: 'idle' | 'buffering' | 'positioning' | 'tracking' | 'predicting' | 'stopped';
  owner: boolean;
  paired: boolean;
  source: LiveAircraft | null;
  target: LivePoint | null;
  message: string;
  delayMs: number;
  ageMs: number | null;
}
export interface LiveDirectory {
  aircraft: LiveAircraft[];
  error?: string;
}

export interface AircraftSystems {
  stage:string; guidance:string; n1:number; n2:number; thrustKN:number; throttle:number;
  gear:number; flap:number; brake:number; spoiler:number; lights:number;
  flowKgS:number; burnedKg:number; fuelKg:number; massKg:number; iasKt:number;
}
export interface FlightRoute {
  origin:string; destination:string; departure:boolean; arrival:boolean;
  departureGap?:number; arrivalGap?:number; maxGap:number; aircraft:string; airline:string; number:string;
}
export interface LandingReview {
  at:number; bracket:number; lat:number; lon:number; runway?:string; bearing?:number;
  station?:number; lateral?:number; spread?:number; sink?:number; flareSeconds?:number;
  flareHeight?:number; rollSeconds?:number; deceleration?:number; crosswind?:number; energyLoss?:number;
  gates:{height:number;at:number;vertical:number;lateral:number;angle:number;sink:number;speed:number;trackError:number;flags:string[]}[];
}
export interface CatalogItem extends FlightRoute {
  key:string; callsign:string; registration:string; start:number; end:number;
}
export interface IndexProgress {
  day:string; state:'running'|'stopped'|'finished'|'failed'; bytes:number; total:number;
  traces:number; segments:number; skipped:number; error?:string;
}
export interface FlightCatalog {
  online?:boolean; rows:CatalogItem[]; offset:number; count:number; days:string[];
  job?:IndexProgress; error?:string;
}

// Ground-start metadata is only used for flight initialization. Route commands
// carry pilot inputs and never contain a desired aircraft pose or velocity.
export interface RouteRunway {
  name: string;
  lat: number;
  lon: number;
  course: number;
  length: number;
  elevation: number;
  width: number;
}
export interface DepartureGate {
 kind:'CA'|'VA'; magneticDeg:number; altitudeFt:number; nominalDistanceM:number;
}
export interface ProcedureFix {
 climbGate?:DepartureGate;
 interceptFt?:number;
 id:string; key:string; lat:number; lon:number; minFt?:number; maxFt?:number; maxKt?:number;
}
export interface PublishedProcedures {
 sid:string; sidTransition:string; star:string; starTransition:string; approach:string; approachTransition:string;
 finalCaptureM?:number; departure:ProcedureFix[]; arrival:ProcedureFix[]; approachFixes:ProcedureFix[];
 source:'local-cifp'; airportDigests:string[];
}
export interface MissionNavigation {
 excludedData?:{rejected:number;examples:string[];unresolved:number};
 cycle:string; source:'default'|'custom'; cruiseAltitudeFt:number;
 fixes:{id:string;lat:number;lon:number;key?:string}[]; airways:string[]; minAltitudeFt:number; maxAltitudeFt:number; moraMaxFt:number;
 terminalClearance:'unverified'|'terrain-screened-synthetic'|'terrain-screened-procedures';
 procedures?:PublishedProcedures;
 importedRoute?:string;
 waypointStations?:{fix:ProcedureFix;distanceM:number}[];
}
export interface TerrainRoutePlan {
 version:'hgt-corridor-1'; source:'local-hgt'; tiles:{name:string;sha256:string;resolution:number}[];
 segments:{fromM:number;toM:number;lat:number;lon:number;endLat:number;endLon:number;halfWidthM:number;terrainMaxM:number;plannedMinM:number;requiredClearanceM:number}[];
 minMarginM:number; terminalScope:'synthetic-runway-aligned'|'published-procedure-corridor'; obstacleClearance:'unverified';
}
export interface MissionPlanEvidence {
 version:'independent-mission-1'; digest:string; routeDistanceM:number; fixCount:number; source:'local-scenery'; navigation:'geometry'|'airway'; alternateRouteDistanceM:number|null;
 terrain?:TerrainRoutePlan; alternateTerrain?:TerrainRoutePlan;
 alternateDigest?:string; alternateRunway?:string; alternatePhaseDistances?:FuelPhaseDistances;
 airwayPlan?:MissionNavigation; alternateAirwayPlan?:MissionNavigation;
}
export interface RoutePlan {
 terrain?:TerrainRoutePlan;
 missionEvidence?:MissionPlanEvidence;
  navigation?:MissionNavigation;
  departure: RouteRunway;
  arrival: RouteRunway;
  first: number;
  last: number;
  distanceM: number;
}
export interface PilotInputs {
  roll: number;
  pitch: number;
  yaw: number;
  throttle: number;
  brakes: number;
  gear: number;
  flap: number;
  spoiler: number;
  lights: number;
  /** Simulator-only reverse request; zero/absent means no reverse. */
  reverse?: number;
  /** Simulator-only attempt index; 1 follows a verified recovery departure. */
  reverseAttempt?: number;
}
export interface SurfacePoint { lat:number; lon:number }
export interface SurfaceLeg { gate:string; heading:number; nodes:SurfacePoint[]; via:string[] }
export interface RunwayExitPlan { runways:RouteRunway[]; exits:SurfaceLeg[] }
export interface SurfacePlan { outbound:SurfaceLeg; inbound:SurfaceLeg; alternatives?:SurfaceLeg[] }
export interface RouteFix extends SurfacePoint { altitude:number; distance:number; ident?:string }
export interface RouteOperations {
 replan?:number;
 count:number; index:number; fix?:RouteFix; engage:boolean; knots:number; selected:number;
 tow:number; moment:number; park:boolean; ground:boolean;
 mcp?: boolean; headingTrue?: number; verticalFpm?: number;
}
export interface RouteCommand {
  incident?:{allowed:number;mask:number;slots?:number[]};
  ops?:RouteOperations;
  historicalClock?: { day: number; seconds: number };
  start: RouteRunway;
  initialize: boolean;
  inputs: PilotInputs;
}
export type AircraftHealthStatus='unknown'|'normal'|'suspect'|'degraded';
export interface AircraftPerformance {
 massDiscontinuity?:boolean;
 flowIntegratedKg?:number;flowObservedSeconds?:number;flowGapSamples?:number;
 massKg:number;massSource:'measured'|'last-valid'|'nominal';
 fuelKg:number|null;fuelFlowKgS:number|null;fuelUsedKg:number|null;instantEnduranceMin:number|null;
}
export interface AircraftHealth {
 gear?:AircraftHealthStatus;flap?:AircraftHealthStatus;
 electrical:AircraftHealthStatus;hydraulic1:AircraftHealthStatus;hydraulic2:AircraftHealthStatus;pressurization:AircraftHealthStatus;
 coverage:number;flags:string[];performance:AircraftPerformance;
}
export interface ExitGuidanceEvidence {revision:'exit-profile-1';phase:'decelerating'|'approach'|'turn-in'|'surface'|'hold'|'vacated'|'protection';name:string;entry:SurfacePoint;gapM:number;stationM:number;remainingM:number;targetMps:number;turnMps:number;brakingMarginM:number|null;measuredDecelMps2:number|null;candidates:number}
export interface FlareControllerEvidence {
 revision:'terminal-response-2'|'terminal-response-3'|'terminal-response-4'|'terminal-response-5'|'terminal-response-6'|'terminal-response-7'|'terminal-response-8'|'terminal-response-9'|'terminal-response-10'|'terminal-response-11'|'terminal-response-12'|'terminal-response-13';
 controllerState?:'active'|'constrained'|'acquiring'|'unverified'|'reserve'|'envelope';
 verticalSource?:'sdk'|'altitude';verticalReason?:string;verticalCorrectionMps?:number;
 mslVelocityMps?:number|null;fallbackSeconds?:number;
 localVy?:number|null;verifiedVy?:number|null;courseTrimDeg?:number;
 motion?:{profile?:boolean;entryExcessM?:number;profileWeight?:number;scheduledDownMps?:number;accelerationResidual?:number;active?:boolean;equilibrium?:number;projectedM?:number;rateGoal?:number;accelerationGoal?:number;stationBias?:number;arrestLead?:number};
 runwayRoomSec?:number|null;landingDemand?:number;unloadAssist?:number;precisionAllowance?:number;stationAdjustmentMps?:number;requiredAccelMps2?:number|null;observedAccelMps2?:number|null;
 requestSynchronized:boolean;targetRateMps2:number|null;projectedErrorMps:number|null;verticalAccelMps2:number;sinkBias:number;terminalSupport:number;reserve:number;desiredPitchCommand:number|null;limitedPitchCommand:number;desiredPower:number|null;limitedPower:number;entryThrustN:number|null;measuredThrustN:number|null;
}
export interface RouteProgress {
 approachPrecision?:{entry?:{height:number;excess:number;travel:number;projectedAlongM:number};courseTrimDeg?:number;verifiedVy?:number|null;correctionMps:number;trimKt:number;projectedM:number|null};
  exitGuidance?:ExitGuidanceEvidence;
 controlAuthority?:ControlAuthority;
 faultControl?:FaultControlState;
 gainTrial?:GainTrialEvidence;
 fuelPlan?:FuelPlan;
 airData?:AirDataState;
 aircraftHealth?:AircraftHealth;
  missionProfile?:'geometry-based'|'published-procedures'|'historical-reference';
  propulsion?:string;
  incident?: IncidentReport;
  speedCeilingKt?:number;
  energyPriority?:'normal'|'low'|'high';
  landingReserveM?:number;
  landingSpeedBudgetKt?:number;
  landingSpeedBudgetFeasible?:boolean;
  releaseReason?:string;
  approachChecks?:string[];
  clearanceM?:number;
  nextTaxi?:string;
  brakingMargin?:number;
  targetGroundKt?:number;
  handoverDwellSeconds?:number;
  exitChange?:string;
  circuitLeg?:number;
  guidance?:string;
  attempts?:number;
  recovery?:string;
  recoveryAdaptation?:{categories:('runway'|'high-speed'|'low-speed'|'unknown-speed'|'vertical'|'configuration'|'alignment'|'disturbance'|'bounce'|'manual'|'other')[];action:'retain'|'constrain';iasKt:number|null;referenceKt:number|null};
  landingDecision?:LandingTransitionDecision;
  flareReferenceKt?:number;
  flareController?:FlareControllerEvidence;
  maxThrust?:number;
  response?:number;
  gate?:string;
  fmsCount?:number;
  fmsOriginalOnly?:boolean;
  apRequested?:boolean;
  surfaceRemaining?:number;
  stage: string;
  distanceM: number;
  remainingM: number;
  lateralM: number;
  verticalM: number;
  targetKt: number;
  targetCourseTrue?: number;
  targetAltitudeFt?: number;
  targetVerticalFpm?: number;
  targetBank: number;
  targetPitch: number;
  actual: LivePoint;
  inputs: PilotInputs;
  elapsed: number;
  fuelUsed?: number;
  rolloutControl?: {derotation?:DerotationSupport;brakeRelief?:number;decelMps2:number;targetDecelMps2:number;stopMarginM:number|null;reverse:number;brake:number;spoiler:number;stopped:boolean;reversePhase?:'waiting'|'deploying'|'deployed'|'stowing'|'stowed'|'blocked';forwardReadback?:number|null;urgent?:boolean;noseStable?:boolean};
}
import type { IncidentReport } from './incidents';
export * from './incidents';
