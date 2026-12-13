#pragma once
void* XPLMFindSymbol(const char*);
typedef void* XPLMCommandRef;
XPLMCommandRef XPLMFindCommand(const char*);
void XPLMCommandOnce(XPLMCommandRef);
void XPLMDebugString(const char*);

void XPLMGetSystemPath(char*);
