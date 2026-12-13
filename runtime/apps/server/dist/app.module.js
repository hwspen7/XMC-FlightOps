"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppModule = void 0;
const common_1 = require("@nestjs/common");
const control_service_1 = require("./control/control.service");
const control_gateway_1 = require("./transport/control.gateway");
const xplane_service_1 = require("./xplane/xplane.service");
const native_bridge_service_1 = require("./native/native-bridge.service");
let AppModule = class AppModule {
};
exports.AppModule = AppModule;
exports.AppModule = AppModule = __decorate([
    (0, common_1.Module)({
        providers: [native_bridge_service_1.NativeBridgeService, xplane_service_1.XPlaneService, control_service_1.ControlService, control_gateway_1.ControlGateway],
    })
], AppModule);
//# sourceMappingURL=app.module.js.map