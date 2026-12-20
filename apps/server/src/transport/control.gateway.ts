import { LiveSession } from '../live-flight/session';
import { Logger, OnModuleDestroy } from '@nestjs/common';
import { ControllerSession } from './controller-session';
import { FlightPackageRecorder } from '../flight-recording/flight-package';
import { FlightRecorder } from '../flight-recording/flight-recorder';
import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway, WebSocketServer, OnGatewayConnection, OnGatewayDisconnect } from '@nestjs/websockets';
import type { ArmRequest, ServerNotice, ServerStatus, SocketMessage } from '@xplane/shared';
import { Server, WebSocket } from 'ws';
import { ControlService } from '../control/control.service';
import { settings } from '../configuration/settings';
import { XPlaneService } from '../xplane/xplane.service';
import { controlPhase } from './control-phase';

@WebSocketGateway({ path: '/control', maxPayload: 12*1024*1024 })
export class ControlGateway implements OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy {
  private readonly live: LiveSession;
  private lastPing = 0;
  private readonly pong = new WeakMap<WebSocket, number>();
  private readonly logger = new Logger(ControlGateway.name);
  private readonly clock = setInterval(() => this.tick(), 50);
  private lastStatusAt = 0;
  private readonly sentReport=new WeakMap<WebSocket,{session:number;gaps:number}>();

  @SubscribeMessage('last-flight-report')
  lastFlightReport(@ConnectedSocket() client:WebSocket,@MessageBody() data:unknown){
    if(!this.live.isPaired(client)&&!this.validPairing(client,data)){
      this.notice(client,'Check the server pairing code.','error');
      return;
    }
    this.live.pairReportViewer(client);
    this.sentReport.delete(client);
    if(!this.live.status(client).evidence)this.notice(client,'No stopped physics report available on this server.','error');
    this.sendStatus(client);
  }
  private readonly attempts = new WeakMap<WebSocket, { count: number; windowStart: number }>();
  private readonly session = new ControllerSession();
  private sessionClient: WebSocket | null = null;
  private readonly recording = new FlightRecorder();
  private readonly flightPackage = new FlightPackageRecorder(undefined, message => this.logger.log(message));

  private readonly detachSnapshot: (()=>void)|undefined;
  @WebSocketServer() server!: Server;

  constructor(
    private readonly control: ControlService,
    private readonly simulator: XPlaneService,
  ) {
    this.live = new LiveSession(this.simulator);
    // Capture every accepted native packet; polling is only for legacy UDP and link maintenance.
    this.detachSnapshot=this.simulator.onNativeSnapshot?.(status=>{
      this.live.onCallbackSnapshot(status);
      this.flightPackage.capture(status,this.control.metrics(),Date.now(),this.live.reference(status));
    });
  }

  handleConnection(client: WebSocket): void {
    this.pong.set(client, Date.now());
    client.on?.('pong', () => this.pong.set(client, Date.now()));
    this.sendStatus(client);
  }

  handleDisconnect(client: WebSocket): void {
    if (this.live.isOwner(client)) this.live.stop('Live Flight console disconnected.');
    if (this.sessionClient === client) this.sessionClient = null;
    if (this.control.suspend(client)) {
      this.logger.warn('Controller connection lost; requested simulator pause');
      this.broadcastStatus();
    }
  }

  @SubscribeMessage('rejoin')
  onRejoin(@ConnectedSocket() client: WebSocket, @MessageBody() data: unknown): void {
    const ticket = data && typeof data === 'object' ? (data as { ticket?: unknown }).ticket : null;
    const replacement = this.session.rejoin(ticket);
    if (!replacement) {
      this.send(client, 'session', { restored: false });
      return;
    }
    // If Safari left a stale WebSocket on the server, do not transfer an
    // active aircraft override to an uncalibrated page. Pause it first.
    if (this.control.isArmed()) this.control.suspend();
    this.sessionClient = client;
    this.send(client, 'session', { restored: true, ticket: replacement });
    this.sendStatus(client);
    this.broadcastStatus();
  }

  @SubscribeMessage('live-directory')
  async liveDirectory(@ConnectedSocket() client: WebSocket, @MessageBody() data: unknown) {
    if (!this.live.isPaired(client) && !this.validPairing(client, data)) {
      this.send(client, 'live-directory', {aircraft: [], error: 'Invalid pairing code or too many attempts. Check the server console.'});
      return;
    }
    try {
      const aircraft = await this.live.directory(client);
      this.send(client, 'live-directory', {aircraft});
    } catch (error) {
      this.send(client, 'live-directory', {aircraft: [], error: error instanceof Error ? error.message : 'Search failed.'});
    }
  }

  @SubscribeMessage('flight-catalog')
  async catalog(@ConnectedSocket() client:WebSocket, @MessageBody() data:unknown) {
    try {
      if (!this.live.isPaired(client) && !this.validPairing(client,data)) throw new Error('Check the server pairing code.');
      this.send(client,'flight-catalog',await this.live.search(client,(data??{}) as Record<string,unknown>));
    } catch (e) { this.send(client,'flight-catalog',{rows:[],days:[],count:0,offset:0,error:e instanceof Error?e.message:'Search failed.'}); }
  }

  @SubscribeMessage('flight-history')
  async history(@ConnectedSocket() client:WebSocket, @MessageBody() data:unknown) {
    const token=(data as {planRequestId?:unknown}|null)?.planRequestId;
    const correlation=typeof token==='string'&&/^[a-f0-9-]{36}$/i.test(token)?{planRequestId:token}:{};
    try {
      if (!this.live.isPaired(client) && !this.validPairing(client,data)) throw new Error('Check the server pairing code.');
      const legs=await this.live.history(client,(data??{}) as Parameters<LiveSession['history']>[1]);
      this.send(client,'flight-history',{legs,...correlation});
    } catch (e) { this.send(client,'flight-history',{legs:[],...correlation,error:e instanceof Error?e.message:'Trace unavailable.'}); }
  }

  @SubscribeMessage('flight-weather')
  async weather(@ConnectedSocket() client:WebSocket, @MessageBody() id:unknown) {
    if (typeof id!=='string' || id.length>64) return;
    try {
      const samples=await this.live.conditions(client,id);
      this.send(client,'flight-weather',{id,samples});
    } catch (e) { this.send(client,'flight-weather',{id,error:e instanceof Error?e.message:'Weather unavailable.'}); }
  }

  @SubscribeMessage('route-go-around')
  goAround(@ConnectedSocket() client: WebSocket) {
    const error=this.live.goAround(client);
    if(error)this.notice(client,error,'error');
    this.broadcastStatus();
  }

  @SubscribeMessage('route-start')
  routeStart(@ConnectedSocket() client:WebSocket, @MessageBody() data:unknown) {
    const error=this.control.isArmed()?'Disarm the mobile controller first.':
      this.live.fly(client,(data??{}) as Parameters<LiveSession['fly']>[1]);
    if(error)this.notice(client,error,'error');
    this.broadcastStatus();
  }

  @SubscribeMessage('replay-start')
  replayStart(@ConnectedSocket() client:WebSocket, @MessageBody() data:unknown) {
    const error=this.control.isArmed()?'Disarm the mobile controller first.':
      this.live.replay(client,(data??{}) as Parameters<LiveSession['replay']>[1]);
    if (error) this.notice(client,error,'error');
    this.broadcastStatus();
  }

  @SubscribeMessage('replay-control')
  replayControl(@ConnectedSocket() client:WebSocket, @MessageBody() data:unknown) {
    const error=this.live.adjust(client,(data??{}) as Parameters<LiveSession['adjust']>[1]);
    if (error) this.notice(client,error,'error');
    this.broadcastStatus();
  }

  @SubscribeMessage('live-start')
  liveStart(@ConnectedSocket() client: WebSocket, @MessageBody() data: unknown) {
    const error = this.control.isArmed() ? 'Disarm the mobile controller first.' : this.live.start(client, data);
    if (error) this.notice(client, error, 'error');
    this.broadcastStatus();
  }

  @SubscribeMessage('live-stop')
  liveStop(@ConnectedSocket() client: WebSocket) {
    if (this.live.isOwner(client)) this.live.stop('Synchronization stopped by the operator.');
    this.broadcastStatus();
  }

  private validPairing(client: WebSocket, data: unknown) {
    const now = Date.now(), previous = this.attempts.get(client);
    const attempts = previous && now - previous.windowStart < 60_000 ? previous : { count: 0, windowStart: now };
    attempts.count++;
    this.attempts.set(client, attempts);
    if (attempts.count > 5 || !data || typeof data !== 'object' ||
        !('pairingCode' in data) || data.pairingCode !== settings.pairingCode) return false;
    this.attempts.delete(client);
    return true;
  }

  @SubscribeMessage('arm')
  onArm(@ConnectedSocket() client: WebSocket, @MessageBody() data: ArmRequest): void {
    if (this.live.active || ['placing','tracking'].includes(this.simulator.status().livePlugin?.state ?? '')) {
      this.notice(client, 'Live Flight owns the player aircraft.', 'error');
      return;
    }
    const alreadyPaired = this.sessionClient === client;
    if (!alreadyPaired && !this.validPairing(client, data)) {
      this.notice(client, 'Invalid pairing code or too many attempts. Try again shortly.', 'error');
      return;
    }
    if (settings.outputEnabled && !this.simulator.status().reachable) {
      this.notice(client, 'X-Plane has not responded to the simulator probe', 'error');
      return;
    }
    if (!this.control.arm(client)) {
      this.notice(client, 'Another controller is already armed', 'error');
      return;
    }
    if (!alreadyPaired) {
      this.sessionClient = client;
      this.send(client, 'session', { restored: true, ticket: this.session.issue() });
    }
    this.logger.log('Controller armed');
    this.broadcastStatus();
  }

  @SubscribeMessage('control')
  onFrame(@ConnectedSocket() client: WebSocket, @MessageBody() data: unknown): void {
    this.control.accept(client, data);
  }

  @SubscribeMessage('throttle')
  onThrottle(@ConnectedSocket() client: WebSocket, @MessageBody() value: unknown): void {
    if (!this.control.throttle(client, value)) this.notice(client, 'Throttle command not accepted. Check arm and simulator output.', 'error');
  }

  @SubscribeMessage('auxiliary')
  onAuxiliary(@ConnectedSocket() client: WebSocket, @MessageBody() action: unknown): void {
    if (!this.control.auxiliary(client, action)) this.notice(client, 'Flight control command not accepted.', 'error');
  }

  @SubscribeMessage('pedal')
  onPedal(@ConnectedSocket() client: WebSocket, @MessageBody() data: unknown): void {
    if (!this.control.pedal(client, data)) {
      // Silent on rate-limited inputs: no modal notices during flight.
    }
  }

  @SubscribeMessage('recording-start')
  onRecordingStart(@ConnectedSocket() client: WebSocket): void {
    if (!this.control.isOwner(client)) return;
    this.recording.start(); this.broadcastStatus();
  }
  @SubscribeMessage('recording-stop')
  onRecordingStop(@ConnectedSocket() client: WebSocket): void {
    if (this.sessionClient !== client) return;
    this.recording.stop(); this.broadcastStatus();
  }
  @SubscribeMessage('recording-export')
  onRecordingExport(@ConnectedSocket() client: WebSocket): void {
    if (this.sessionClient !== client || this.control.isArmed() || this.recording.status().active) return;
    this.send(client, 'recording-csv', { filename: 'xplane-flight-recording.csv', csv: this.recording.csv() });
  }

  @SubscribeMessage('suspend')
  onSuspend(@ConnectedSocket() client: WebSocket): void {
    if (this.control.suspend(client)) {
      this.logger.warn('Controller interrupted; requested simulator pause');
      this.broadcastStatus();
    }
  }

  @SubscribeMessage('resume')
  onResume(@ConnectedSocket() client: WebSocket): void {
    if (!this.control.resume(client)) {
      this.notice(client, 'Resume requires a recent motion sample, confirmed native control and a plugin-owned pause.', 'error');
    }
  }

  @SubscribeMessage('disarm')
  onDisarm(@ConnectedSocket() client: WebSocket): void {
    if (this.control.disarm(client)) {
      this.logger.log('Controller disarmed');
      this.broadcastStatus();
    }
  }

  private tick(): void {
    if (Date.now()-this.lastPing >= 3000 && this.server) {
      this.lastPing = Date.now();
      for (const client of this.server.clients) {
        if (Date.now()-(this.pong.get(client) ?? 0) > 10000) client.terminate();
        else if (client.readyState === WebSocket.OPEN) client.ping();
      }
    }
    this.live.tick();
    const snapshot=this.simulator.status();
    if(snapshot.transport!=='native'||!snapshot.telemetryFresh||!this.detachSnapshot)this.flightPackage.capture(snapshot,this.control.metrics());
    if (this.recording.status().active) {
      this.recording.capture(this.simulator.status(), this.control.metrics());
      if (!this.control.isArmed()) this.recording.stop();
    }
    if (this.control.checkTimeout()) {
      this.logger.warn('Controller timed out; requested simulator pause and released override');
      this.broadcastStatus();
    }
    const owner = this.control.currentOwner();
    const authorityFailure = this.control.checkNativeAuthority();
    if (authorityFailure) {
      const nativeError = this.simulator.status().nativeArmError;
      const reason = nativeError && nativeError !== 'none' ? nativeError : null;
      this.logger.warn(authorityFailure === 'lost'
        ? 'Native control authority was lost; controller disarmed'
        : `Native plugin did not confirm ARM; controller disarmed${reason ? ` (${reason})` : ' (no C++ rejection reason reported)'}`);
      if (owner instanceof WebSocket) {
        const detail = reason ? ` C++ reason: ${reason}.` : ' Check X-Plane Log.txt for native ARM diagnostics.';
        this.notice(owner, authorityFailure === 'lost'
          ? 'X-Plane released control authority. Recenter and arm again.'
          : `X-Plane did not accept control.${detail}`, 'error');
      }
      this.broadcastStatus();
    }
    if (Date.now() - this.lastStatusAt > (this.simulator.status().reachable ? 80 : 1000)) {
      this.lastStatusAt = Date.now();
      this.broadcastStatus();
    }
  }

  private sendStatus(client: WebSocket): void {
    const simulator = this.simulator.status();
    const liveFlight=this.live.status(client);
    const report=liveFlight.evidence;
    // Final reports may be many megabytes. Do not enqueue a full audit at
    // telemetry frequency. Retransmit on reconnect, request or save error.
    if(!report||this.live.reportPending){
      this.sentReport.delete(client);
      delete liveFlight.evidence;
    }else{
      const previous=this.sentReport.get(client);
      liveFlight.evidenceSession=report.session;
      if(previous?.session===report.session&&previous.gaps===report.gaps.length)delete liveFlight.evidence;
    }
    this.send(client, 'status', {
      liveFlight,
      armed: this.control.isArmed(),
      ownedByYou: this.control.isOwner(client),
      simulator,
      controlPhase: controlPhase(this.control.isArmed(), simulator),
      control: this.control.metrics(),
      recording: this.recording.status(),
    } satisfies ServerStatus);
    if(liveFlight.evidence&&client.readyState===WebSocket.OPEN)
      this.sentReport.set(client,{session:liveFlight.evidence.session,gaps:liveFlight.evidence.gaps.length});
  }

  private broadcastStatus(): void {
    if (!this.server) return;
    for (const client of this.server.clients) this.sendStatus(client);
  }

  private notice(client: WebSocket, message: string, severity: ServerNotice['severity']): void {
    this.send(client, 'notice', { message, severity } satisfies ServerNotice);
  }

  private send<T>(client: WebSocket, event: string, data: T): void {
    if (client.readyState !== WebSocket.OPEN) return;
    const message: SocketMessage<T> = { event, data };
    client.send(JSON.stringify(message));
  }

  onModuleDestroy(): void {
    clearInterval(this.clock);
    this.live.stop('Server stopped.');
    this.detachSnapshot?.();
    this.flightPackage.finish();
    this.control.suspend();
    this.recording.stop();
  }
}
