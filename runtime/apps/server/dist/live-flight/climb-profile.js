"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.climbLimit = climbLimit;
// Simulator planning envelope, derived from archive 1797733420056.
// 24,000 to 34,400 ft took 80,006 m of track (mean gradient 0.03962).
// Retain the established initial climb and do not move a published minimum.
const changeM = 24000 * .3048;
function climbLimit(startM, distanceM) {
    const lower = Math.min(Math.max(0, changeM - startM) / .08, Math.max(0, distanceM));
    return startM + lower * .08 + Math.max(0, distanceM - lower) * .04;
}
//# sourceMappingURL=climb-profile.js.map