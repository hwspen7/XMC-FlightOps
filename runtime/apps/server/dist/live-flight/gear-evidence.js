"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.gearObservation = gearObservation;
exports.gearContact = gearContact;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
function gearObservation(t) {
    const read = (key) => Array.from({ length: 10 }, (_, i) => { const v = t[(key + i)]; return finite(v) ? v : null; });
    const radius = read('wheelRadius'), tireX = read('wheelX'), attachX = read('wheelAttachX'), deploy = read('wheelDeploy'), ground = read('wheelGround');
    const raw = { radius, tireX, attachX, deploy, ground };
    const reject = (reason) => ({ reason, source: null, raw, contact: null });
    if (radius.some(v => v === null || v < 0))
        return reject('radius-unavailable');
    const ids = radius.flatMap((v, i) => v !== null && v > .05 ? [i] : []);
    if (ids.length !== 3)
        return reject('unsupported-wheel-count');
    if (ids.some(i => deploy[i] === null || deploy[i] < .95 || deploy[i] > 1.01))
        return reject('gear-not-fully-deployed');
    if (ids.some(i => ground[i] !== 0 && ground[i] !== 1))
        return reject('contact-unavailable');
    const classify = (x) => {
        if (ids.some(i => x[i] === null))
            return null;
        const nose = ids.filter(i => Math.abs(x[i]) < .3), left = ids.filter(i => x[i] < -1), right = ids.filter(i => x[i] > 1);
        if (nose.length !== 1 || left.length !== 1 || right.length !== 1 || Math.abs(x[left[0]] + x[right[0]]) > .2 * Math.max(Math.abs(x[left[0]]), Math.abs(x[right[0]])))
            return null;
        return { nose: nose[0], left: left[0], right: right[0] };
    };
    const a = classify(tireX), b = classify(attachX);
    if (a && b && (a.nose !== b.nose || a.left !== b.left || a.right !== b.right))
        return reject('geometry-conflict');
    const layout = a ?? b;
    if (!layout)
        return reject('lateral-geometry-unavailable');
    return { reason: 'verified', source: a ? 'tire' : 'attachment', raw, contact: { layout, nose: ground[layout.nose] === 1, left: ground[layout.left] === 1, right: ground[layout.right] === 1 } };
}
function gearContact(t) { return gearObservation(t).contact ?? undefined; }
//# sourceMappingURL=gear-evidence.js.map