import type { LiveAircraft, LiveFlightStatus, LivePoint, SimulatorStatus } from '@xplane/shared';
import { AdsbSource, ConnectionError, FRESH_MS, POLL_MS } from './source';
import { DELAY_MS, Trajectory } from './trajectory';

interface Bridge {
  status(): SimulatorStatus;
  liveFrame(session: number, at: number, target: LivePoint | null): void;
}

function blocked(sim: SimulatorStatus): string {
  if (sim.transport !== 'native' || !sim.outputEnabled) return 'Enable native transport and simulator output.';
  if (!sim.telemetryFresh || !sim.livePlugin) return 'Waiting for the Live Flight plugin.';
  if (sim.telemetry.aircraftIcao !== 'B738' || !sim.livePlugin.stockB738)
    return 'Load the default Laminar Research Boeing 737-800 (B738) and check the installed plugin.';
  if (sim.nativeArmed !== false || sim.simPaused !== false) return 'Disarm motion control and unpause X-Plane.';
  if (['busy','unsupported'].includes(sim.livePlugin.state)) return 'Player override is busy or required DataRefs are unavailable.';
  return '';
}

export class LiveSession {
  private run: ReturnType<typeof newRun> | null = null;
  private message = '';
  private readonly paired = new WeakSet<object>();
  private readonly selected = new WeakMap<object, LiveAircraft[]>();
  private readonly searching = new WeakSet<object>();
  constructor(private readonly bridge: Bridge, private readonly source = new AdsbSource()) {}

  get active() { return !!this.run; }
  isOwner(client: object) { return this.run?.owner === client; }
  isPaired(client: object) { return this.paired.has(client); }

  async directory(client: object) {
    if (this.searching.has(client)) throw new Error('A search is already in progress.');
    this.paired.add(client);
    this.searching.add(client);
    try {
      const rows = await this.source.list();
      this.selected.set(client, rows);
      return rows;
    } finally { this.searching.delete(client); }
  }

  start(client: object, hex: unknown) {
    if (this.run) return 'Another sync is in progress.';
    const aircraft = this.selected.get(client)?.find(row => row.hex === hex);
    if (!aircraft || !this.paired.has(client)) return 'Refresh the directory and select a B738.';
    const sim = this.bridge.status();
    const error = blocked(sim);
    if (error) return error;
    if (['tracking','placing'].includes(sim.livePlugin!.state)) return 'Waiting for the previous sync to stop.';
    this.message = '';
    this.run = newRun(client, aircraft);
    this.tick();
    return '';
  }

  status(client: object): LiveFlightStatus {
    const run = this.run;
    return {
      paired: this.isPaired(client), owner: this.isOwner(client),
      phase: run?.phase ?? (this.message ? 'stopped' : 'idle'),
      source: run?.source ?? null, target: run?.target ?? null,
      ageMs: run?.source ? Math.max(0, Date.now()-run.source.at) : null,
      delayMs: DELAY_MS, message: run?.warning ?? this.message,
    };
  }

  stop(message: string) {
    const run = this.run;
    if (!run) return;
    this.run = null;
    this.message = message;
    if (run.session) {
      this.bridge.liveFrame(run.session, Date.now(), null);
      this.bridge.liveFrame(run.session, Date.now(), null);
    }
  }

  private async poll(run: ReturnType<typeof newRun>) {
    run.pending = true;
    try {
      const row = await this.source.read(run.selected.hex);
      if (this.run !== run) return;
      if (!row) return this.stop('Airborne B738 signal unavailable or incomplete.');
      if (row.callsign !== run.selected.callsign || row.hex !== run.selected.hex)
        return this.stop('Flight identity changed.');
      if (run.path.add(row)) {
        run.source = row;
        run.warning = '';
      }
    } catch (e) {
      if (this.run !== run) return;
      const message = e instanceof Error ? e.message : 'ADS-B request failed.';
      if (run.source && e instanceof ConnectionError) run.warning = message;
      else this.stop(message);
    } finally { run.pending = false; }
  }

  tick() {
    const run = this.run;
    if (!run) return;
    const now = Date.now(), sim = this.bridge.status(), plugin = sim.livePlugin;
    const placing = run.phase === 'positioning';
    // XPLMPlaceUserAtLocation can temporarily block the flight loop during scenery loading.
    if (placing && now-run.session > 180000) return this.stop('Scenery load timed out.');
    if (now < run.lastTick || now-run.lastTick > 1500) return this.stop('Server clock or scheduler interrupted.');
    run.lastTick = now;
    if (!placing || sim.telemetryFresh) {
      if (sim.simPaused && run.session) return this.stop('X-Plane paused. Reload the flight before resuming.');
      const error = blocked(sim);
      if (error) return this.stop(error);
      if (plugin && run.session && plugin.session === run.session && ['failed','stopped'].includes(plugin.state))
        return this.stop('Plugin released the flight path. Check X-Plane and reload the flight.');
      if (run.phase === 'tracking' || run.phase === 'predicting') {
        if (plugin?.session !== run.session || plugin.state !== 'tracking') return this.stop('Native tracking confirmation lost.');
      }
    }
    if (now >= run.nextPoll && !run.pending) {
      run.nextPoll = now + POLL_MS;
      void this.poll(run);
    }
    if (now-(run.source?.at ?? run.started) > FRESH_MS) return this.stop('ADS-B position expired.');
    const target = run.path.sample(now);
    if (!target) {
      if (run.session || now-run.started > 22000) this.stop('Not enough timely ADS-B observations.');
      return;
    }
    if (target.mslM < 0 || Math.abs(target.lat)>85) return this.stop('Outside the supported airborne range.');
    if (!run.session) run.session = now;
    run.target = target;
    if (plugin?.session === run.session && plugin.state === 'tracking') {
      run.phase = target.at > run.source!.at ? 'predicting' : 'tracking';
    } else {
      run.phase = 'positioning';
      // Avoid filling the UDP receive queue while X-Plane loads scenery.
      if (!sim.telemetryFresh || (sim.lastHeartbeatAgeMs ?? 0) > 500) return;
      if (now-run.session > 3000 && plugin?.session !== run.session)
        return this.stop('Plugin did not acknowledge positioning. Check the clocks and plugin version.');
    }
    this.bridge.liveFrame(run.session, now, target);
  }
}

function newRun(owner: object, selected: LiveAircraft) {
  return { owner, selected, phase: 'buffering' as LiveFlightStatus['phase'], path: new Trajectory(),
    started: Date.now(), lastTick: Date.now(), session: 0, nextPoll: 0, pending: false,
    warning: '', source: null as LiveAircraft | null, target: null as LivePoint | null };
}
