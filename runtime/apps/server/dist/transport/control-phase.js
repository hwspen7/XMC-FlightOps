"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.controlPhase = controlPhase;
/** A paired controller is not necessarily authorized by the simulator. */
function controlPhase(armed, simulator) {
    if (!armed)
        return 'idle';
    if (!simulator.outputEnabled)
        return 'preview';
    if (simulator.transport !== 'native')
        return 'unverified';
    return simulator.reachable && simulator.nativeArmed === true ? 'active' : 'pending';
}
//# sourceMappingURL=control-phase.js.map