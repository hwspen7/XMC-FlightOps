#pragma once
using XPLMProbeRef=void*;
enum {xplm_ProbeY=0,xplm_ProbeHitTerrain=0};
struct XPLMProbeInfo_t {int structSize;float locationX,locationY,locationZ; int is_wet;};
XPLMProbeRef XPLMCreateProbe(int);
void XPLMDestroyProbe(XPLMProbeRef);
int XPLMProbeTerrainXYZ(XPLMProbeRef,float,float,float,XPLMProbeInfo_t*);
