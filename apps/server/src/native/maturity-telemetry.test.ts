import { describe, expect, it } from 'vitest';
import { parseNativeTelemetry } from './native-protocol';
import { emptyTelemetry, TELEMETRY_DEFINITIONS } from '../xplane/telemetry';
const token = 'ValidNativeSharedToken_123';
const decode = (fields: string) => parseNativeTelemetry(Buffer.from(`XMT1|${token}|armed=0|${fields}`), token);
describe('extended native observability contract', () => {
  it('preserves established main-branch data names and parses new subsystems', () => {
    const values = decode(
      'normalLoadG=1.2|egtLeftC=650|fuelFlowLeftKgS=0.5|electricalBusVolts=28|hydraulicFluid1Ratio=0.6|generatorLeftOn=1|nativeRiskScore=18|nativeAlertFlags=4',
    )?.values;
    expect(values).toMatchObject({
      normalLoadG: 1.2,
      egtLeftC: 650,
      fuelFlowLeftKgS: 0.5,
      electricalBusVolts: 28,
      hydraulicFluid1Ratio: 0.6,
      generatorLeftOn: 1,
      nativeRiskScore: 18,
      nativeAlertFlags: 4,
    });
  });
  it('rejects duplicate readings and invalid ranges', () => {
    expect(decode('nativeRiskScore=101')).toBeNull();
    expect(decode('nativeAlertFlags=4096')).toBeNull();
    expect(decode('hydraulicFluid1Ratio=2')).toBeNull();
    expect(decode('generatorLeftOn=3')).toBeNull();
    expect(decode('egtLeftC=300|egtLeftC=350')).toBeNull();
    expect(decode('nativeEventCount=-1')).toBeNull();
  });
  it('exposes null for unsupported aircraft and keeps legacy datarefs unique', () => {
    const initial = emptyTelemetry();
    expect(initial.normalLoadG).toBeNull();
    expect(initial.hydraulicPressure1Raw).toBeNull();
    expect(initial.nativeRiskScore).toBeNull();
    const ids = TELEMETRY_DEFINITIONS.map((d) => d.index);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
describe('indexed aircraft telemetry', () => {
  const read = (s: string) => parseNativeTelemetry(Buffer.from('XMT1|test|armed=0|' + s), 'test');
  it('retains engine, wheel, atmospheric and navigation channels', () => {
    expect(
      read('engineCount=16|engThrust15=222|wheelGround9=1|airDensity=1.22|navLateralValid=0')?.values,
    ).toMatchObject({ engThrust15: 222, wheelGround9: 1, airDensity: 1.22, navLateralValid: 0 });
  });
  it.each([
    'engineCount=-1',
    'engineCount=17',
    'engineCount=1.2',
    'wheelGround3=2',
    'wheelGround10=0',
    'engThrust16=3',
    'navVerticalValid=4',
    'engFlow0=NaN',
  ])('rejects %s', (s) => expect(read(s)).toBeNull());
});
