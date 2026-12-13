#pragma once
int XPLMCountFMSEntries();
int XPLMGetDestinationFMSEntry();
void XPLMClearFMSEntry(int);
void XPLMSetFMSEntryLatLon(int,float,float,int);
void XPLMGetFMSEntryInfo(int,int*,char*,int*,int*,float*,float*);
void XPLMSetDestinationFMSEntry(int);
void XPLMSetDisplayedFMSEntry(int);
