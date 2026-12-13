import { useEffect, useState } from 'react';
import { LiveFlight } from './components/monitor/LiveFlight';
import { MobileCockpit } from './views/MobileCockpit';
import { useFlightController } from './hooks/useFlightController';
import { useViewMode } from './hooks/useViewMode';
import { FlightReconstruction } from './components/monitor/FlightReconstruction';
import { OperationsSuite } from './components/monitor/OperationsSuite';
import { ProfessionalDashboard } from './components/monitor/ProfessionalDashboard';
import './styles/systems-health.css';
import './styles/monitor-layout-refinement.css';
import './styles/professional-dashboard.css';

type Workspace = 'overview' | 'operations' | 'reconstruction' | 'analytics' | 'live';

function DesktopWorkspace({ flight, onMobile }: { flight: ReturnType<typeof useFlightController>; onMobile: () => void }) {
  const [page, setPage] = useState<Workspace>(() => (['live','operations','reconstruction','analytics'] as const).find(p=>p===new URLSearchParams(window.location.search).get('page'))??'overview');
  const { serverStatus, connected } = flight.socket;
  return <div className="xpd-workspace">
    <nav className="xpd-workspace-nav" aria-label="Desktop flight monitoring sections">
      <div className="xpd-workspace-brand">✈ XPLANE MOTION CONTROLLER</div>
      {([['overview', '01 · LIVE OVERVIEW'], ['operations', '02 · OPERATIONS'], ['analytics', 'FLIGHT ANALYTICS'], ['reconstruction', 'FLIGHT RECONSTRUCTION'], ['live', 'REAL-WORLD FLIGHT OPS']] as const).map(([id, label]) =>
        <button type="button" key={id} className={page === id ? 'active' : ''} aria-current={page === id ? 'page' : undefined} onClick={() => setPage(id)}>{label}</button>
      )}
      {serverStatus.liveFlight?.owner && page !== 'live' &&
        <button type="button" className="active" onClick={() => setPage('live')}>● SYNC · {serverStatus.liveFlight.phase.toUpperCase()}</button>}
      <span className={connected && serverStatus.simulator.telemetryFresh ? 'xpd-live' : 'xpd-not-live'}>{connected && serverStatus.simulator.telemetryFresh ? '● LIVE SIMULATOR FEED' : '○ DATA UNAVAILABLE'}</span>
    </nav>
    <div hidden={page !== 'live'} className="xpd-workspace-page"><LiveFlight socket={flight.socket} visible={page === 'live'}/></div>
    {/* Keep the live overview and operations recorder mounted across workspace switches. */}
    <div hidden={page !== 'overview'} className="xpd-workspace-page">
      <ProfessionalDashboard status={serverStatus} connected={connected} onMobile={serverStatus.liveFlight?.owner ? () => setPage('live') : onMobile}/>
    </div>
    <div hidden={page !== 'operations'} className="xpd-workspace-page">
      <OperationsSuite status={serverStatus} connected={connected} onMobile={serverStatus.liveFlight?.owner ? () => setPage('live') : onMobile}/>
    </div>
    <div hidden={page !== 'reconstruction' && page !== 'analytics'} className="xpd-workspace-page"><FlightReconstruction analytics={page==='analytics'} status={serverStatus} connected={connected} showReplay={()=>setPage('reconstruction')}/></div>
  </div>;
}

export function App() {
  const { mode, changeMode } = useViewMode();
  const flight = useFlightController();

  useEffect(() => {
    if (mode === 'desktop') flight.disarm();
  }, [mode, flight.disarm]);

  return mode === 'mobile'
    ? <MobileCockpit flight={flight} onDesktop={() => { flight.disarm(); changeMode('desktop'); }} />
    : <DesktopWorkspace flight={flight} onMobile={() => changeMode('mobile')}/>;
}
