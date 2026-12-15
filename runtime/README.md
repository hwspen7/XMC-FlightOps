# Direct Windows runtime checkout

The compiled application and Windows plugin are tracked on `feature/live-flight`. The installer restores third-party dependencies using npm and copies the matched shared package. Player control requires the stock Laminar Research Boeing 737-800. Flight Analytics still supports other aircraft.

From the repository root, with X-Plane and any previous XMC server closed:

```powershell
.\Install.cmd "G:\Steam\steamapps\common\X-Plane 12"
.\Start.cmd
```

Node.js 24 or newer and network access to the npm registry are required for installation. Re-run Install.cmd after runtime updates. The installer creates runtime/.env, backs up the old plugin and configuration in runtime/live-flight-backups, and copies win.xpl into the simulator. The server runs from runtime/apps/server; see console output and docs/live-flight.md for test procedure. A source change does not automatically update these compiled files; publish matching runtime files whenever the application or plugin changes.

## Simulator scenarios

Open **Historical Flight**. For [scheduled failures and accident reconstruction](Live-Flight.md#failure-scenarios-and-accident-reconstruction), install this plugin even if the previous build also reported protocol 7. The plugin checks 409 candidate selectors. Open **Physics flight → Scheduled failures** to inspect available channels, load one of 12 editable scenarios or export the availability CSV. Automatic rerouting is opt-in. Leave the simulator supervised and confirm release and pause after stopping. In-simulator acceptance remains pending.

## Current physics flight scope

Runway-to-runway only: automatic takeoff, airborne flight, approach, landing, reverse thrust, braking and full stop on the arrival runway. The mission panel no longer offers gate or taxi options. Legacy recorded reports remain readable.
