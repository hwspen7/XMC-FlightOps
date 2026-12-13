"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.COMMAND_PATHS = void 0;
exports.isAuxiliaryAction = isAuxiliaryAction;
exports.encodeCommand = encodeCommand;
exports.COMMAND_PATHS = {
    'trim-up': 'sim/flight_controls/pitch_trim_up',
    'trim-down': 'sim/flight_controls/pitch_trim_down',
    'flaps-up': 'sim/flight_controls/flaps_up',
    'flaps-down': 'sim/flight_controls/flaps_down',
    'gear-toggle': 'sim/flight_controls/landing_gear_toggle',
    'spoilers-toggle': 'sim/flight_controls/speed_brakes_toggle',
    'view-left': 'sim/general/rot_left',
    'view-right': 'sim/general/rot_right',
    'view-up': 'sim/general/rot_up',
    'view-down': 'sim/general/rot_down',
    'view-center': 'sim/view/3d_cockpit_cmnd_look',
    'view-zoom-in': 'sim/general/zoom_in',
    'view-zoom-out': 'sim/general/zoom_out',
};
function isAuxiliaryAction(value) {
    return typeof value === 'string' && Object.prototype.hasOwnProperty.call(exports.COMMAND_PATHS, value);
}
function encodeCommand(path) {
    if (!/^sim\/[a-zA-Z0-9_/-]+$/.test(path))
        throw new Error('Invalid simulator command');
    return Buffer.concat([Buffer.from('CMND\0', 'ascii'), Buffer.from(path + '\0', 'ascii')]);
}
//# sourceMappingURL=commands.js.map