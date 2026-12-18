import {expect,it} from 'vitest';
import type {LandingRolloutSample} from '@xplane/shared';
import {measureMotionCoverage} from './motion-coverage';
import {entryWindow,finalTrim,motionCommand,verifiedVertical,trackTrim} from './terminal-motion';
import {adaptiveFlareEntry,measuredFlare,newFlareResponse} from './guidance-shaping';
import {precisionApproach,stationFlareSink,precisionAllowance,mainGearPitch} from './landing-precision';
import {assessContactForecast,dynamicContact,flareRoomSeconds,landingPlan,newContactTrend,updateContactTrend,normalFlareSink} from './landing-planning';

it('requires consistent altitude and velocity history, never advances on duplicate samples',()=>{
 const s={};
 for(let i=0;i<3;i++)expect(verifiedVertical(s,100-.06*i,-1,-1.4,.06)).toBeNull();
 expect(verifiedVertical(s,99.82,-1,-1.4,.06)).toBe(-1);
 const saved={...s};
 expect(verifiedVertical(s,0,0,0,0)).toBeNull();
 expect(s).toEqual(saved);
 for(const [alt,v] of [[85,-1],[99.76,0],[99.76,NaN],[99.76,-9]]){
  const bad={...s};
  expect(verifiedVertical(bad,alt,v,-1.4,.06)).toBeNull();
  expect(verifiedVertical(bad,99.70,-1,-1.4,.06)).toBeNull();
 }
});

it('corrects persistent signed path errors and freezes lateral trim before contact',()=>{
 for(const sign of [-1,1]){
  const s={course:0,descent:0};
  const t={dt:.1,lateral:sign*3.7,distance:1800,vertical:-5,gs:84,vy:-4.4,speedMargin:4,flare:false};
  for(let i=0;i<300;i++)finalTrim(s,t);
  const r=finalTrim(s,t);
  expect(sign*r.course).toBeLessThan(-.25);
  expect(Math.abs(r.course)).toBeLessThanOrEqual(.32);
  expect(r.descent).toBeGreaterThan(.55);
  for(const change of [{distance:150},{vertical:2},{speedMargin:0},{vy:-6}])
   expect(finalTrim({...s},{...t,...change}).descent).toBe(0);
  const copy={...s};finalTrim(s,{...t,flare:true});
  expect(s).toEqual(copy);
 }
});

it('maintains rate damping through a shallow indicated descent, then releases on invalid geometry or float',()=>{
 const t={vy:-.81,along:605,gs:82,aimM:500,height:2.81,pitch:2.61,rate:-1.55,load:.938,
  previous:.35,room:9,speedMargin:1.5,dt:.06};
 const state=newFlareResponse();
 let command=t.previous;
 for(const fpm of [-211,-200,-185,-169,-171,-182,-205]){
  const o=measuredFlare(state,{motion:t,dt:t.dt,height:t.height,start:22.69,sink:fpm*.00508,target:-1.2,
   pitch:t.pitch,rate:t.rate,g:t.load,ias:159.5,reference:158,power:.25,command,
   normalLanding:true,previousRequest:{pitch:command,power:.1},runwayRoomSec:t.room});
  expect(state.motion?.active).toBe(true);
  expect(state.motion?.stationBias).toBe(0);
  expect(o.command).toBeGreaterThan(command);
  expect(o.command-command).toBeLessThanOrEqual(.85*t.dt+1e-8);
  command=o.command;
 }
 for(const change of [{room:3},{vy:0},{speedMargin:8},{load:1.15},{pitch:6.3},{height:NaN},{dt:0}]){
  expect(motionCommand({},{...t,...change})).toBeNull();
 }
 const early={...t,vy:-3.5,rate:.55,load:1.05,along:180,height:12};
 const active={stationBias:0};
 motionCommand(active,early);
 expect(active.stationBias).toBeGreaterThan(.05);
 motionCommand(active,{...early,vy:-5});
 expect(active.stationBias).toBe(0);
});

it('retains compression support but avoids forcing the limiter during a controlled nose descent',()=>{
 expect(mainGearPitch(1.2,.35,-.7,.44,1.6,1.02)).toBeLessThan(.85);
 expect(mainGearPitch(1.2,.35,-2.5,.44,1.6,1.02)).toBe(.95);
});

// Local sensitivity model fitted to three dry simulator captures. Estimate
// vertical velocity from the indicated signal and its smoothed derivative,
// then fit acceleration and pitch response separately. Only the plant has
// these fitted coefficients. It has no wheel or structural load model.
function model(gain=1,lift=1,lag=1,dt=.06,enabled=true,established=false,entryStation=-21.69,recordedClock=false,seed?:{height:number;vy:number;indicated:number}){
 const st=newFlareResponse(),trend=newContactTrend(),check={};
 if(established)Object.assign(trend,{sink:-4.31,speed:84,observed:1,accel:-.16});
 const start=seed?.height??22.69;
 let along=entryStation,h=start,v=seed?.vy??-4.5,ind=seed?.indicated??v+.174,p=.768,q=-.148,ias=162.924,th=1.028,gload=.982;
 let u=.181124,power=.256303,maxP=p,minQ=0,maxU=0;
 const entry=ind,length=4006.38;

 // In the jitter test carry a verified final into flare. The controller
 // sees the elapsed interval. The plant advances over the next interval.
 if(recordedClock)for(let i=10;i>0;i--)verifiedVertical(check,h+6-i*.06*v,v-.013*84.4,ind,.06,v);
 for(let i=0;i<(recordedClock?flareV19.length-1:15/dt);i++){
  if(recordedClock)dt=i?flareV19[i][0]-flareV19[i-1][0]:.06;
  const gs=ias/1.94384449+0.6;
  const base=normalFlareSink(h,start,entry);
  const plan=landingPlan(length,76955,gs,0,0);
  updateContactTrend(trend,ind,gs,dt);
  const w=dynamicContact({height:h,sink:ind,speed:gs,along,length},trend,plan);
  const forecast=assessContactForecast(w,length,h);
  if(along>0&&forecast.mode==='outside')throw Error('Outside simulated landing envelope');
  const room=forecast.mode==='within'?flareRoomSeconds(w,length,gs):null;
  const target=room!=null&&room>6&&w.stationM!=null&&w.trendStationM!=null?stationFlareSink(base,{length,along,gs,height:h,start,down:-ind,rate:q,accel:w.accel,load:gload,constant:w.stationM,trend:w.trendStationM,room,speedMargin:ias-158}):base;
  const verified=verifiedVertical(check,h+6,v-.013*gs,ind,dt,v);
  const o=measuredFlare(st,{dt,height:h,start,sink:ind,target,pitch:p,rate:q,g:gload,ias,reference:158,power:.256303,
    command:u,motion:enabled&&verified!=null?{vy:verified,along,gs,aimM:500}:undefined,normalLanding:true,thrustN:th*50000,previousRequest:{pitch:u,power},runwayRoomSec:room,precisionAllowance:precisionAllowance(length,w.stationM,w.trendStationM)});
  if(recordedClock)dt=flareV19[i+1][0]-flareV19[i][0];
  const angle=p-Math.atan2(v,ias/1.94384449)*180/Math.PI,ge=Math.exp(-h/8);
  const dq=1.17848+10.73311*u*gain-.41579*q-.96905*angle-4.16416*ge+1.05847*th;
  const dv=lift*(-3.77053+.68863*angle-.10912*q+1.00412*ge+.27541*th+.18018*(ias-160));
  const di=-.64613-.19690*angle+1.36744*th-.00651*v,dth=(-.00628+3.30490*power-.83256*th)/lag;
  q+=dq*dt;p+=q*dt;ind+=(v-ind)*dt;v+=dv*dt;ias+=di*dt;th=Math.max(0,th+dth*dt);
  along+=gs*dt;h+=v*dt;gload=1+(-3.1973+.59526*angle-.03629*q+.91069*ge+.17986*th+.15767*(ias-160))/9.81;
  u=o.command;power=o.power;maxP=Math.max(maxP,p);maxU=Math.max(maxU,u);minQ=Math.min(minQ,q);
  if(h<=.45)return {along,ind:ind/.00508,v:v/.00508,p,q,u,maxP,minQ,maxU};
 }
 throw Error('No simulated touchdown');
}

it('bounds sink and actuator peaks across lag, lift, pitch gain and sample period perturbations',()=>{
 const baseline=model(1,1,1,.06,false);
 expect(baseline.along).toBeGreaterThan(700);
 expect(baseline.v).toBeLessThan(-360);
 let band=0,earlier=0;
 for(const gain of [.94,1,1.06])for(const lift of [.9,1,1.1])for(const lag of [.8,1,1.2])for(const dt of [.04,.06,.1]){
  const old=model(gain,lift,lag,dt,false),r=model(gain,lift,lag,dt);
  expect(r.v).toBeGreaterThan(-220);expect(r.v).toBeLessThan(0);
  expect(r.ind).toBeGreaterThan(-250);
  expect(r.maxU).toBeLessThan(.8);expect(r.minQ).toBeGreaterThan(-.8);
  expect(r.p).toBeGreaterThan(2);expect(r.maxP).toBeLessThan(6);
  expect(r.along).toBeGreaterThan(350);expect(r.along).toBeLessThan(600);
  if(r.along<=600)band++;
  if(r.along<old.along)earlier++;
 }
 expect(band).toBe(81);
 expect(earlier).toBe(81);
});

it('does not learn pitch equilibrium from the first flare frame when final approach has already established a trend',()=>{
 let inside=0;
 for(const gain of [.94,1,1.06])for(const lift of [.9,1,1.1])for(const lag of [.8,1,1.2]){
  for(const dt of [.025,.04,.05,.06,.0625,.08,.1,.125,.2]){
   const r=model(gain,lift,lag,dt,true,true);
   expect(r.ind).toBeGreaterThan(-250);
   expect(r.v).toBeGreaterThan(-220);expect(r.v).toBeLessThan(0);
   expect(r.p).toBeGreaterThan(2);expect(r.maxP).toBeLessThan(6);
   expect(r.maxU).toBeLessThan(.8);expect(r.minQ).toBeGreaterThan(-.8);
   expect(r.along).toBeGreaterThan(350);expect(r.along).toBeLessThan(600);
   if(r.along<=600)inside++;
  }
 }
 expect(inside).toBe(243);
});


// Measured simulator inputs only. No session identifiers or flight plan.
// Relative time (s), MSL (m), local Vy, VSI (fpm), AGL (ft), pitch, pitch rate,
// load, IAS, ground speed (kt), runway station (m), sink target (fpm), room (s).
const flareV19:number[][]=[
 [0,27.9662273,-5.582557,-851.27,74.30851,0.7675439,-0.1487335,0.9819948,162.9254,164.2447,-20.8869429,-851.27,16.3440562],
 [0.069885,27.647055,-5.595212,-853.6562,73.1892,0.7572306,-0.1384191,0.9809142,162.93,164.2478,-14.8961376,-840.6711794,16.3658308],
 [0.138,27.3426796,-5.608164,-855.9299,72.08904,0.7489213,-0.1060139,0.9797076,162.9345,164.2509,-9.1991463,-830.2536915,16.3885776],
 [0.174377,27.1779564,-5.615545,-857.162,71.47999,0.7456161,-0.0781436,0.9786858,162.937,164.2525,-6.1229177,-824.4865567,16.401766],
 [0.243347,26.8613947,-5.629796,-859.5325,70.36927,0.7424374,-0.0162932,0.9789214,162.9418,164.2557,-0.2252052,-813.9690754,16.4227015],
 [0.313232,26.5488885,-5.643834,-861.8804,69.29481,0.743925,0.0561668,0.9790294,162.9466,164.2588,5.5791205,-803.7949425,16.4416544],
 [0.348266,26.3874459,-5.651044,-863.0981,68.72023,0.7467731,0.0988599,0.9789053,162.949,164.2604,8.5706732,-798.3542064,16.4527211],
 [0.408874,26.1154655,-5.662822,-865.157,67.7535,0.7551194,0.1745913,0.9799764,162.9531,164.2631,13.6001572,-789.200176,16.4711686],
 [0.480102,25.7849818,-5.676178,-867.6711,66.58152,0.7713933,0.2698666,0.9815711,162.9578,164.2662,19.6949457,-778.1026197,16.493217],
 [0.548034,25.469744,-5.68775,-870.0775,65.51509,0.7933867,0.364515,0.9833506,162.9619,164.2691,25.492992,-768.0045234,16.5104474],
 [0.580505,25.3192347,-5.692831,-871.2276,64.9467,0.8061962,0.4115542,0.9841634,162.9637,164.2704,28.2563538,-762.6224008,16.5226791],
 [0.64917,25.0080889,-5.702094,-873.6053,63.83751,0.8375214,0.5083283,0.9868519,162.967,164.273,33.9602068,-752.1194072,16.5432169],
 [0.716125,24.6969402,-5.709507,-875.9734,62.72691,0.8752714,0.6044136,0.989761,162.9697,164.2753,39.654063,-741.6030622,16.5635267],
 [0.785278,24.3749571,-5.715007,-878.4012,61.59904,0.9210693,0.702751,0.9931774,162.9717,164.2774,45.5381729,-730.9231865,16.582652],
 [0.817871,24.2253085,-5.716759,-879.5159,61.05467,0.9446539,0.7483529,0.9947069,162.9723,164.2782,48.2709614,-725.7685109,16.5927679],
 [0.884582,23.9147853,-5.718533,-881.793,59.9658,0.9982146,0.8401154,0.998676,162.9728,164.2797,53.9394785,-715.4579287,16.6105285],
 [0.948547,23.6190109,-5.71771,-883.9,58.87838,1.054778,0.9232552,1.00263,162.9722,164.2806,59.3383637,-705.1610767,16.6303285],
 [1.017334,23.3027827,-5.714039,-886.067,57.8042,1.121078,1.00914,1.007032,162.9704,164.2812,65.1137198,-694.9895951,16.6447394],
 [1.084533,22.9914275,-5.707349,-888.0881,56.74474,1.191997,1.088702,1.011776,162.9671,164.2811,70.8066824,-684.9574981,16.6582745],
 [1.11914,22.8325351,-5.702713,-889.0682,56.20717,1.230258,1.127457,1.014175,162.9649,164.2809,73.7157466,-679.8672122,16.6646048],
 [1.189514,22.5094268,-5.690573,-890.9357,55.06532,1.312173,1.201032,1.019526,162.959,164.2798,79.6420305,-669.0549589,16.6799929],
 [1.259216,22.1859735,-5.674642,-892.6085,53.88805,1.399338,1.267696,1.024931,162.9513,164.278,85.5930957,-657.9073112,16.6964736],
 [1.293884,22.0321518,-5.66572,-893.3244,53.33189,1.442501,1.297522,1.027452,162.9469,164.2768,88.4311442,-652.6409954,16.7036342],
 [1.362976,21.7135575,-5.644354,-894.6233,52.20631,1.535249,1.354237,1.033057,162.9365,164.2737,94.3286022,-641.9828038,16.7156444],
 [1.432068,21.4017587,-5.619543,-895.6248,51.10338,1.630062,1.402606,1.038614,162.9243,164.2698,100.1298402,-631.5390865,16.7254171],
 [1.468139,21.2406892,-5.605189,-896.0256,50.52486,1.680498,1.425052,1.041454,162.9172,164.2674,103.1399436,-626.0610423,16.7303621],
 [1.536071,20.928837,-5.574312,-896.5524,49.41796,1.780745,1.462867,1.047179,162.9017,164.262,108.9969027,-615.5797329,16.7377783],
 [1.602112,20.6328722,-5.541165,-896.7188,48.36148,1.878748,1.491739,1.052553,162.885,164.2559,114.5955929,-605.5758537,16.7435698],
 [1.634765,20.4898436,-5.523787,-896.6722,47.87585,1.927012,1.503385,1.055089,162.8762,164.2525,117.316741,-600.9773911,16.7441073],
 [1.701172,20.1981392,-5.485536,-896.2993,46.86984,2.027085,1.521859,1.060377,162.8567,164.2449,122.9013005,-591.4514157,16.7449483],
 [1.765014,19.9174133,-5.445088,-895.5608,45.88009,2.125179,1.532736,1.065485,162.836,164.2366,128.3241617,-582.0794074,16.7454932],
 [1.832519,19.6254918,-5.399188,-894.3601,44.86506,2.228699,1.537002,1.070613,162.8123,164.2268,134.0196295,-572.4680211,16.7432311],
 [1.899902,19.3422328,-5.351498,-892.739,43.84545,2.330285,1.534364,1.071523,162.7872,164.2162,139.6067903,-562.8132664,16.7414316],
 [1.957824,19.0902233,-5.308036,-890.8885,42.98106,2.421317,1.526979,1.071869,162.7631,164.2061,144.6310886,-554.6283003,16.7352602],
 [1.989563,18.9556771,-5.284626,-889.7396,42.5143,2.470075,1.520898,1.074223,162.7496,164.2004,147.3346283,-550.2085189,16.7257974],
 [2.05603,18.6814629,-5.234157,-887.0317,41.47375,2.569566,1.503388,1.078954,162.7205,164.1881,152.89329,-540.355482,16.7101967],
 [2.12146,18.4110714,-5.180781,-883.8625,40.51895,2.66755,1.480317,1.083327,162.6898,164.1747,158.4435101,-531.3144175,16.6875708],
 [2.193542,18.1291127,-5.121444,-879.997,39.52313,2.769355,1.453025,1.087353,162.6557,164.1594,164.3116628,-521.884932,16.661669],
 [2.22998,17.9807442,-5.088803,-877.7215,38.9978,2.822784,1.439216,1.089227,162.6369,164.1508,167.4351073,-516.9105474,16.6465294],
 [2.290222,17.7380761,-5.033229,-873.6276,38.10175,2.910027,1.41675,1.092324,162.6049,164.1357,172.6002482,-508.4257906,16.6230783],
 [2.359253,17.4655779,-4.967734,-868.4586,37.15021,3.007957,1.395785,1.095402,162.567,164.1172,178.489631,-499.4155953,16.5905638],
 [2.427551,17.2047003,-4.901952,-862.909,36.24714,3.102131,1.380614,1.098338,162.529,164.0979,184.2238176,-490.8643656,16.556361],
 [2.495605,16.9465133,-4.833682,-856.8031,35.31708,3.196079,1.367853,1.101442,162.4896,164.0769,189.9991242,-482.0575658,16.5223233],
 [2.531921,16.8159972,-4.797874,-853.4726,34.86331,3.243897,1.360985,1.102953,162.469,164.0655,192.9594251,-477.7607876,16.5029155],
 [2.598571,16.565753,-4.726587,-846.6113,34.04376,3.336116,1.343895,1.106151,162.4282,164.0421,198.7174341,-470.0004144,16.4592689],
 [2.664734,16.3261106,-4.654891,-839.4252,33.22584,3.424833,1.320387,1.109241,162.3876,164.0176,204.3404321,-462.2554757,16.417443],
 [2.728515,16.1018777,-4.584605,-832.1247,32.50785,3.507793,1.290334,1.11201,162.3481,163.9926,209.7069866,-455.4567808,16.3720824],
 [2.795959,15.8694303,-4.508337,-823.9199,31.72842,3.593212,1.249236,1.114816,162.3055,163.9644,215.3877472,-448.0763065,16.3246825],
 [2.828125,15.760504,-4.471336,-819.8453,31.37305,3.632837,1.225359,1.116272,162.285,163.9502,218.0939346,-444.7112844,16.3002418],
 [2.893432,15.5423263,-4.394878,-811.2106,30.6734,3.710991,1.170872,1.118318,162.2428,163.92,223.6056636,-438.0862522,16.2483287],
 [2.958435,15.3303666,-4.317623,-802.1883,29.99794,3.784957,1.110072,1.12017,162.2003,163.8881,229.0855425,-431.6902767,16.194101],
 [3.026123,15.1151506,-4.236121,-792.3388,29.27337,3.857458,1.039385,1.121693,162.1557,163.8529,234.787444,-424.8292754,16.138513],
 [3.089843,14.9150407,-4.157621,-782.5294,28.58995,3.921938,0.9662726,1.122674,162.1129,163.8174,240.2244694,-418.3579261,16.0834266],
 [3.156738,14.7146676,-4.076573,-772.0261,27.92397,3.983201,0.8895278,1.123021,162.0686,163.779,245.8112654,-412.0517174,16.0234985],
 [3.191284,14.6141097,-4.035023,-766.4854,27.5754,4.012614,0.8503885,1.123014,162.0458,163.7585,248.6725033,-408.751085,15.9929277],
 [3.259399,14.4139343,-3.950566,-754.8927,26.88257,4.068331,0.7707622,1.122909,161.9995,163.7153,254.4909515,-402.1906318,15.9275761],
 [3.315735,14.257696,-3.883098,-745.3079,26.3737,4.10904,0.70777,1.122409,161.9624,163.6791,259.1529906,-397.372108,15.87114],
 [3.388061,14.0572092,-3.794615,-732.2578,25.76135,4.157464,0.6259444,1.121517,161.9136,163.6293,265.3041289,-391.5737253,15.787814],
 [3.421447,13.9673222,-3.754228,-726.1358,25.46673,4.177699,0.5879786,1.12111,161.8913,163.6057,268.1271492,-388.783949,15.7501251],
 [3.487915,13.792389,-3.674385,-713.7054,24.89464,4.214173,0.511905,1.119933,161.8471,163.5575,273.7456071,-383.3667909,15.673269],
 [3.551758,13.6306361,-3.599175,-701.588,24.29925,4.244217,0.4399355,1.118527,161.8054,163.51,279.096747,-377.7290035,15.6047154],
 [3.617431,13.4681157,-3.522435,-688.7693,23.78406,4.270568,0.3677526,1.116557,161.7626,163.4594,284.6369669,-372.8506353,15.5207252],
 [3.682007,13.3133553,-3.448462,-675.9484,23.29053,4.291964,0.3008245,1.114373,161.721,163.4084,290.076306,-368.177367,15.4351847],
 [3.749572,13.1572028,-3.373119,-662.3735,22.87153,4.309823,0.2365861,1.111658,161.6782,163.3538,295.7392478,-364.2098283,15.3331474],
 [3.783142,13.0827422,-3.337155,-655.6743,22.64545,4.317079,0.2106431,1.109579,161.6576,163.3266,298.5047163,-362.0690618,15.2854864],
 [3.851318,12.9293465,-3.262887,-641.3911,22.18204,4.329883,0.1639085,1.106574,161.6145,163.2682,304.3426944,-357.6810018,15.1777252],
 [3.91571,12.791713,-3.196101,-628.0413,21.77648,4.339163,0.1295484,1.103481,161.5752,163.2129,309.7502042,-353.8407273,15.0745918],
 [3.982361,12.6548179,-3.129569,-614.2396,21.39286,4.346663,0.1012521,1.10051,161.5354,163.155,315.2990181,-350.2082041,14.9627489],
 [4.01416,12.5894472,-3.097746,-607.468,21.23037,4.349697,0.0890871,1.098996,161.5162,163.1263,318.0118036,-348.6695755,14.901586],
 [4.080566,12.4600508,-3.034608,-593.7122,20.85835,4.354692,0.0658257,1.096338,161.4777,163.0672,323.5086923,-345.1468935,14.7863055],
 [4.14624,12.3327752,-2.972298,-579.7258,20.53267,4.358236,0.0429355,1.093554,161.4391,163.0064,329.0897039,-342.063008,14.6543892],
 [4.21643,12.2035604,-2.908923,-565.0589,20.22468,4.360338,0.0195109,1.090573,161.399,162.9414,334.9450676,-339.1466302,14.5098837],
 [4.250549,12.1420349,-2.878747,-557.9164,20.07484,4.360781,0.0084683,1.089072,161.3797,162.9094,337.8036396,-337.7277854,14.4370574],
 [4.31903,12.0212736,-2.819492,-543.5958,19.70127,4.360546,-0.0132899,1.086255,161.341,162.8443,343.5547635,-334.1904263,14.2999528],
 [4.387817,11.9038293,-2.76189,-529.2914,19.36843,4.358825,-0.0346156,1.083314,161.3023,162.778,349.3360673,-331.0387423,14.1512628],
 [4.423401,11.8475819,-2.734347,-522.3127,19.20139,4.357449,-0.0447585,1.081888,161.2833,162.7453,352.1742531,-329.4570294,14.0837645],
 [4.494079,11.7310612,-2.677474,-507.5837,18.91905,4.353421,-0.0650225,1.078683,161.2432,162.6752,358.2050077,-326.7835333,13.9061716],
 [4.564758,11.6201633,-2.62366,-493.2515,18.63266,4.348083,-0.0837322,1.075611,161.2038,162.6056,364.1433461,-325.0624845,13.7323511],
 [4.596924,11.5696698,-2.599273,-486.6326,18.51292,4.345142,-0.0924826,1.074208,161.1854,162.5729,366.9145835,-324.2059632,13.6433964],
 [4.665649,11.469481,-2.549739,-473.3157,18.21774,4.338269,-0.1102832,1.075419,161.148,162.506,372.5462225,-320.9403314,13.485491],
 [4.730041,11.375298,-2.50208,-460.5725,17.78527,4.330431,-0.1284747,1.073001,161.1116,162.4407,378.0162185,-316.0476953,13.3514402],
 [4.794433,11.2869733,-2.457398,-448.3913,17.41553,4.321645,-0.1468866,1.07053,161.0762,162.3773,383.313609,-312.5466028,13.2190954],
 [4.862426,11.1943402,-2.410811,-435.4305,17.00555,4.310854,-0.1656036,1.067727,161.0377,162.3086,389.0521145,-308.664475,13.068483],
 [4.920288,11.1177844,-2.3726,-424.5591,16.7326,4.300691,-0.1797481,1.065172,161.0048,162.2499,393.9450462,-306.0798933,12.9189314],
 [4.98468,11.0367505,-2.332552,-412.9172,16.43487,4.288695,-0.1945437,1.062537,160.9687,162.1859,399.2796199,-303.2606682,12.7623538],
 [5.018615,10.9946551,-2.311888,-406.8077,16.25932,4.281921,-0.2030159,1.06135,160.9494,162.1519,402.1170646,-301.5983737,12.6813432],
 [5.083679,10.9156833,-2.273405,-395.2519,15.8761,4.268071,-0.2200457,1.058819,160.9122,162.0866,407.5675144,-297.9696381,12.5370112],
 [5.150879,10.8381616,-2.235658,-383.7883,15.51871,4.252921,-0.2362469,1.060105,160.8742,162.0204,413.0870957,-294.5854885,12.3913899],
 [5.22052,10.7587938,-2.19539,-371.9176,15.19896,4.235755,-0.2527213,1.057124,160.8337,161.95,418.9297912,-291.5577546,12.2071031],
 [5.291748,10.680562,-2.156594,-360.0898,14.8899,4.217077,-0.2679923,1.05374,160.7921,161.8779,424.8921369,-288.631245,12.0132634],
 [5.325378,10.6448239,-2.139257,-354.6541,14.72254,4.207983,-0.2737054,1.052057,160.7725,161.844,427.6850758,-287.046502,11.9337885],
 [5.385803,10.5828122,-2.109684,-345.1681,14.41665,4.191414,-0.2831134,1.049712,160.7376,161.7839,432.6380849,-284.1500093,11.8013167],
 [5.453613,10.512894,-2.077006,-334.4184,14.09717,4.171402,-0.2965861,1.047099,160.6969,161.7138,438.3893676,-281.1248321,11.613624],
 [5.521728,10.4459686,-2.046603,-324.0888,13.83384,4.15062,-0.3118869,1.044207,160.6564,161.6444,444.0663628,-278.6313428,11.4211143],
 [5.587707,10.3826234,-2.018868,-314.298,13.53902,4.129376,-0.3260215,1.041404,160.6166,161.5766,449.5984143,-275.8396727,11.2464934],
 [5.613403,10.3609603,-2.00963,-310.9482,13.47151,4.121756,-0.3307039,1.040403,160.6026,161.5529,451.5263768,-275.2004161,11.2036629],
 [5.680176,10.2971978,-1.983363,-301.105,13.28332,4.098273,-0.3437432,1.037262,160.5605,161.4816,457.3081009,-273.4184325,10.9460683],
 [5.74646,10.2386626,-1.960397,-292.1173,13.07084,4.075303,-0.3571631,1.034757,160.5206,161.4141,462.756377,-271.4064453,10.7612724],
 [5.811279,10.1819926,-1.939271,-283.4803,12.86562,4.051552,-0.373112,1.032259,160.4807,161.3471,468.1593826,-269.4632035,10.5682786],
 [5.876709,10.1258762,-1.919405,-275.0133,12.65838,4.026281,-0.3939496,1.029957,160.4399,161.279,473.6332909,-267.5008342,10.3749939],
 [5.943725,10.0701672,-1.900811,-266.7175,12.46925,3.999006,-0.4208502,1.027476,160.398,161.2098,479.1877234,-265.7099497,10.1840603],
 [6.013,10.0138633,-1.883407,-258.4713,12.3137,3.968735,-0.4540147,1.024628,160.3545,161.1382,484.9200561,-264.2370365,9.9764781],
 [6.045776,9.9873711,-1.875726,-254.6513,12.20407,3.953425,-0.4721794,1.023601,160.3335,161.104,487.6567656,-263.1989427,9.8999468],
 [6.111267,9.935448,-1.861768,-247.2888,12.00577,3.921164,-0.5100824,1.020752,160.2916,161.036,493.090483,-261.3212269,9.747124],
 [6.176941,9.8843843,-1.849974,-240.2327,11.84047,3.886543,-0.5430978,1.017022,160.2495,160.9679,498.5173862,-259.7559902,9.5945912],
 [6.237121,9.8393493,-1.841634,-234.1849,11.72692,3.854142,-0.5616106,1.013428,160.2116,160.9069,503.3611746,-258.6807778,9.4755704],
 [6.299499,9.7923371,-1.835011,-228.0779,11.61407,3.819165,-0.5718747,1.009853,160.1713,160.8424,508.4623603,-257.6121936,9.3437566],
 [6.361328,9.7445589,-1.830283,-222.1183,11.43521,3.782949,-0.5767473,1.006842,160.1299,160.776,513.6798528,-255.9185564,9.2367493],
 [6.430114,9.6916167,-1.827168,-215.8427,11.26027,3.74239,-0.5796368,1.003643,160.0834,160.7019,519.4851733,-254.262038,9.1313852],
 [6.50061,9.6388892,-1.826113,-209.9585,11.06249,3.701741,-0.5819979,1.000773,160.0367,160.6278,525.276155,-252.3892461,9.1000121],
 [6.535217,9.6127228,-1.825985,-207.181,10.96673,3.681401,-0.5908108,1.000993,160.0134,160.5911,528.1491463,-251.4824883,9.094657],
 [6.604492,9.5601546,-1.82653,-201.8914,10.79783,3.639071,-0.6233647,0.998729,159.9663,160.5175,533.9158489,-249.883163,9.0795061],
 [6.671875,9.5091395,-1.828114,-197.1358,10.6414,3.595276,-0.6747971,0.9973467,159.9203,160.4466,539.4978915,-248.401917,9.0951703],
 [6.707824,9.4824356,-1.829226,-194.7935,10.57912,3.570725,-0.7136499,0.9972311,159.8962,160.4098,542.4121137,-247.8121835,9.1160734],
 [6.775085,9.4311322,-1.832394,-190.5786,10.46258,3.51934,-0.8027132,0.9943687,159.8498,160.3394,547.9919533,-246.7086585,9.1427654],
 [6.843139,9.3786146,-1.837381,-186.6485,10.4061,3.460345,-0.9100171,0.9917251,159.8022,160.2682,553.667045,-246.1738457,9.1509587],
 [6.876281,9.3534062,-1.840577,-184.9003,10.37777,3.429448,-0.9652542,0.9898553,159.7795,160.2343,556.3741726,-245.905587,9.1757876],
 [6.942871,9.3017328,-1.849262,-181.5955,10.23043,3.361091,-1.074073,0.9851926,159.7332,160.1655,561.8778246,-244.5104148,9.2751935],
 [7.008728,9.2502007,-1.861001,-178.6745,10.10124,3.287088,-1.171851,0.9800764,159.6878,160.098,567.2893101,-243.2871061,9.3812835],
 [7.07782,9.195081,-1.876952,-175.9637,9.973834,3.202815,-1.264287,0.9745634,159.6402,160.0272,572.9710129,-242.0806903,9.4995588],
 [7.110779,9.1681346,-1.886032,-174.7938,9.963463,3.160119,-1.304566,0.971494,159.6173,159.9932,575.7028723,-241.9824866,9.534286],
 [7.194702,9.0995661,-1.912736,-172.271,9.819875,3.048443,-1.393304,0.9645542,159.5609,159.9085,582.5008454,-240.6228423,9.6968242],
 [7.222351,9.0773607,-1.922449,-171.5917,9.76646,3.011659,-1.416526,0.9617009,159.5432,159.8817,584.6518338,-240.1170521,9.7662821],
 [7.284057,9.021941,-1.948855,-170.1834,9.667693,2.919588,-1.462786,0.956103,159.5002,159.8162,589.9062311,-239.1818209,9.8852735],
 [7.371216,8.9440967,-1.990106,-168.8733,9.512209,2.791069,-1.51045,0.9485858,159.4428,159.7278,597.0038198,-237.7095326,10.0815056],
 [7.435486,8.8823982,-2.025812,-168.3587,9.357431,2.691323,-1.531534,0.9427497,159.3997,159.6607,602.390823,-236.2439294,10.2523491],
 [7.477356,8.8473123,-2.047041,-168.2595,9.260817,2.635822,-1.538548,0.93962,159.3762,159.6238,605.3619183,-235.3290851,10.3716461],
 [7.541931,8.7774671,-2.090839,-168.4576,9.150248,2.528483,-1.545678,0.9341241,159.3312,159.5529,611.0798058,-234.2820999,10.5199626],
 [7.611267,8.7033756,-2.139402,-169.1912,8.982915,2.4196,-1.538606,0.9279742,159.2862,159.4813,616.875002,-232.6976126,10.7033215],
 [7.646911,8.6653174,-2.165103,-169.7628,8.904871,2.366014,-1.526313,0.92457,159.2641,159.446,619.7474048,-231.9586088,10.7946844],
 [7.717407,8.5859344,-2.219596,-171.3434,8.744794,2.259909,-1.491637,0.9195173,159.2198,159.3751,625.522527,-230.4428291,10.9673191],
 [7.779175,8.5156647,-2.268417,-173.1422,8.566532,2.172362,-1.452158,0.9152594,159.1825,159.3156,630.4062869,-228.7548544,11.1250212],
 [7.845092,8.4296793,-2.32837,-175.7953,8.336128,2.0734,-1.39499,0.911103,159.1391,159.2466,636.114853,-226.5731436,11.3025639],
 [7.913025,8.3417535,-2.389339,-178.9624,8.129025,1.981116,-1.330416,0.9074754,159.0969,159.18,641.6755403,-224.6120716,11.4546856],
 [7.945678,8.2979945,-2.419505,-180.6905,8.020141,1.938404,-1.295634,0.9056306,159.0766,159.1482,644.3473427,-223.5810418,11.4871066],
 [8.012085,8.2055309,-2.482435,-184.6409,7.777977,1.854846,-1.221257,0.9031766,159.035,159.0839,649.8008246,-221.2879748,11.5618609],
 [8.076904,8.1112223,-2.545248,-189.0372,7.521129,1.778189,-1.145236,0.9009767,158.9942,159.022,655.1187863,-218.8558641,11.6426429],
 [8.143554,8.0104753,-2.610803,-194.0884,7.245458,1.705146,-1.060944,0.8992944,158.9522,158.9595,660.5554253,-216.2455171,11.7290244],
 [8.210449,7.9054932,-2.677227,-199.6816,6.9694,1.637984,-0.9717905,0.8979868,158.9099,158.8979,665.9808222,-213.6315057,11.8137581],
 [8.246277,7.8481765,-2.712647,-202.8605,6.795098,1.604934,-0.9216462,0.8973157,158.8874,158.8657,668.848794,-211.9810285,11.8658546],
 [8.31488,7.7309764,-2.783086,-209.5911,6.529956,1.54476,-0.8198671,0.8968889,158.8422,158.8028,674.5267917,-209.4703813,11.9422913],
 [8.38623,7.6058142,-2.855477,-217.0716,6.175913,1.490687,-0.7085782,0.8969097,158.7953,158.7393,680.3404443,-206.1179247,12.0389042],
 [8.421203,7.541964,-2.891566,-220.9833,5.990131,1.467021,-0.6432353,0.894973,158.7718,158.7083,683.2163705,-204.3587426,12.0870248],
 [8.491699,7.4110454,-2.963843,-229.169,5.62399,1.427748,-0.4885215,0.8958913,158.7244,158.6469,688.9391889,-200.8917292,12.1761675],
 [8.52716,7.3425542,-3.000472,-233.5275,5.39292,1.412117,-0.400681,0.8952234,158.6999,158.6161,691.8472118,-198.7037121,12.2300299],
 [8.596313,7.2053437,-3.070674,-242.3824,5.037903,1.39104,-0.2245162,0.898971,158.6516,158.5569,697.5126261,-195.3420326,12.3041594],
 [8.661255,7.071046,-3.134343,-251.1764,4.665352,1.381719,-0.0754125,0.9037048,158.6048,158.5022,702.8738988,-191.8143225,12.3757421],
 [8.729309,6.9276997,-3.196836,-260.674,4.284549,1.381709,0.0604703,0.9090034,158.5554,158.4473,708.4223346,-188.2084736,12.4406024],
 [8.762451,6.8569163,-3.225691,-265.3904,4.09552,1.384845,0.1194787,0.9120045,158.5311,158.4217,711.103485,-186.4185455,12.4701363],
 [8.832214,6.705809,-3.283238,-275.5008,3.637273,1.397445,0.2369141,0.9176881,158.4794,158.3707,716.7120925,-182.0793743,12.5393893],
 [8.896789,6.5565922,-3.33476,-285.4948,3.105346,1.417201,0.351148,0.9239622,158.4285,158.3252,722.1145882,-177.0425223,12.6164114],
 [8.96289,6.404746,-3.381923,-295.6411,2.636202,1.444518,0.4681556,0.9303502,158.3768,158.2834,727.4926699,-172.6001667,12.6714785],
 [9.032043,6.2470374,-3.425398,-306.1168,2.137464,1.48035,0.5886775,0.9376244,158.3231,158.2443,732.9687171,-167.8775835,12.7235382],
 [9.066467,6.1631638,-3.446089,-311.6506,1.84479,1.502409,0.6525267,0.9420136,158.2945,158.2251,735.8414743,-165.106234,12.7536259],
];

it('reacquires measured descent on a complete V19 flare and keeps support through VSI lag',()=>{
 const st=newFlareResponse(),check={};
 let last=-.06,command=.181491,power=.256161,verified=0,active=0,lastRate=0,arrest=0;
 for(const [clock,alt,local,ind,agl,pitch,rate,g,ias,gs,along,target,room] of flareV19){
  const dt=clock-last;last=clock;
  const v=verifiedVertical(check,alt,local,ind*.00508,dt);
  if(v!=null){verified++;lastRate=v;}
  const o=measuredFlare(st,{dt,height:agl*.3048,start:flareV19[0][4]*.3048,sink:ind*.00508,
   target:target*.00508,pitch,rate,g,ias,reference:158,power:.256161,command,
   normalLanding:true,previousRequest:{pitch:command,power},runwayRoomSec:room,
   motion:v==null?undefined:{vy:v,along,gs:gs/1.94384449,aimM:500}});
  if(st.motion?.active){
   active++;
   if(ind> -200&&rate< -1&&g<1&&st.motion.rateGoal!>0)arrest++;
  }
  command=o.command;power=o.power;
 }
 expect(verified).toBe(150);
 expect(active).toBeGreaterThanOrEqual(145);
 expect(arrest).toBeGreaterThan(0);
 expect(lastRate/.00508).toBeLessThan(-450);
 expect(lastRate/.00508).toBeGreaterThan(-500);
});

it('checks both projection signs, stale height, corrupted SDK, missing data and reacquisition',()=>{
 for(const bias of [-1.18,0,1.46]){
  const check={};
  const sample=(i:number,projection= -1.1)=>verifiedVertical(check,30-.055*i,-1.1+bias,-.9,.05,projection);
  for(let i=0;i<4;i++)expect(sample(i)).toBeNull();
  expect(sample(4)).toBeCloseTo(-1.1,6);
  expect(sample(5,.3)).toBeNull();
  for(let i=6;i<10;i++)expect(sample(i)).toBeNull();
  expect(sample(10)).toBeCloseTo(-1.1,6);
  expect(sample(11,NaN)).toBeNull();
  expect(verifiedVertical(check,30,null,-1,.05)).toBeNull();
  for(let i=0;i<12;i++)expect(verifiedVertical(check,30,-1,-1,.05)).toBeNull();
 }
 const trim={course:0,descent:0};
 for(let i=0;i<50;i++)trackTrim(trim,.1,-4,1000,false);
 expect(trackTrim(trim,.1,-4,150,true)).toBeGreaterThan(.05);
 expect(trim.descent).toBe(0);
});

it('recomputes coverage from clock, pitch and measured vertical motion even with false mode labels',()=>{
 const rows=Array.from({length:61},(_,i)=>({clock:i/20,mslM:30-i/20,localVy:-2.08,mslVelocityMps:-1,
  stage:'Flare',ground:0,sinkFpm:-185,pitchRequest:.4,motionControl:{controllerState:'active',verifiedVy:-1,
   limitedPitchCommand:.4,verticalSource:'sdk',runwayRoomSec:9,requestSynchronized:true}} as LandingRolloutSample));
 const measure=()=>measureMotionCoverage(rows,{} as LandingRolloutSample,true);
 expect(measure().activeFraction).toBe(1);
 expect(measure().contradictions).toBe(0);
 rows[30].pitchRequest=.02;
 expect(measure().contradictions).toBe(1);
 for(const x of rows.slice(22,35))delete x.motionControl;
 expect(measure().longestFallbackSeconds).toBeGreaterThan(.5);
 for(const x of rows)if(x.motionControl)x.motionControl.controllerState='constrained';
 expect(measure().activeFrames).toBe(0);
 rows[60].mslVelocityMps=2;
 expect(measure().preContactMps).toBeNull();
});

it('reduces persistent high path error before flare without driving an overshoot',()=>{
 for(const bias of [.5,.65,.8])for(const lag of [1,2,3]){
  const gs=84,nominal=-gs*Math.tan(Math.PI/60),st={course:0,descent:0};
  let excess=12,vy=nominal,station=0;
  for(let distance=3600;distance>0;distance-=gs*.06){
   const agl=15.24-distance*nominal/gs+excess;
   if(agl<=22.69){station=-distance;break;}
   const term=finalTrim(st,{dt:.06,lateral:0,distance,vertical:-excess,gs,vy,speedMargin:4,flare:false});
   const base=precisionApproach({length:4006,gs,distance,vertical:-excess,sink:vy,agl,ias:162,reference:158});
   const correction=Math.min(.95,base.correctionMps+term.descent);
   vy+=(nominal-excess/9-correction+bias-vy)*.06/lag;
   excess+=(vy-nominal)*.06;
   expect(excess).toBeGreaterThan(0);
  }
  expect(station).toBeLessThan(-120);
  expect(station).toBeGreaterThan(-150);
  expect(excess).toBeLessThan(1);
 }
});

it('keeps both measured and indicated sink within 250 fpm across nominal and residual high entries',()=>{
 const nominal=(15.24-22.69)/Math.tan(Math.PI/60);
 for(const entry of [nominal,-120,-90,-60])for(const gain of [.94,1,1.06])for(const lift of [.9,1,1.1])
 for(const lag of [.8,1,1.2])for(const dt of [.025,.04,.05,.06,.0625,.08,.1,.125,.2]){
  const r=model(gain,lift,lag,dt,true,true,entry);
  expect(r.along).toBeGreaterThan(350);expect(r.along).toBeLessThan(600);
  expect(r.v).toBeGreaterThan(-220);expect(r.v).toBeLessThan(0);
  expect(r.ind).toBeGreaterThan(-250);expect(r.ind).toBeLessThan(0);
  expect(r.p).toBeGreaterThan(2);expect(r.maxP).toBeLessThan(6);
  expect(r.maxU).toBeLessThan(.8);expect(r.minQ).toBeGreaterThan(-.8);
 }
});

it('withdraws early arrest on diminishing reserve, late station or low sink',()=>{
 const t={dt:.06,vy:-2.5,height:5,pitch:3,rate:.4,load:1.05,previous:.45,room:10,
   speedMargin:3,along:240,gs:80,aimM:500};
 const lead=(x:typeof t)=>{const s={arrestLead:0};motionCommand(s,x);return s.arrestLead;};
 expect(lead(t)).toBeGreaterThan(.1);
 for(const change of [{vy:-.85},{height:.75},{speedMargin:-1},{room:5},{along:500},{pitch:5.6}])
  expect(lead({...t,...change})).toBe(0);
});

it('runs the feedback loop at the measured variable sample intervals with a warm approach history',()=>{
 for(const station of [-21.69,-60,-90,-120,(15.24-22.69)/Math.tan(Math.PI/60)]){
  for(const gain of [.94,1,1.06])for(const lift of [.9,1,1.1])for(const lag of [.8,1,1.2]){
   const r=model(gain,lift,lag,.06,true,true,station,true);
   expect(r.along).toBeGreaterThan(350);expect(r.along).toBeLessThan(600);
   expect(r.v).toBeGreaterThan(-220);expect(r.v).toBeLessThan(0);
   expect(r.ind).toBeGreaterThan(-250);
   expect(r.p).toBeGreaterThan(2);expect(r.maxP).toBeLessThan(6);
   expect(r.maxU).toBeLessThan(.8);expect(r.minQ).toBeGreaterThan(-.8);
  }
 }
});

it('predicts residual excess, respects approach energy, and does not delay a nominal entry',()=>{
 const t={gs:84,distance:950,nominal:19,vertical:-6,vy:-4.1};
 const entry=entryWindow(t)!;
 expect(entry.height).toBeGreaterThan(t.nominal);
 expect(entry.height).toBeLessThanOrEqual(t.nominal+3);
 expect(entryWindow({...t,vy:-5.1})!.excess).toBeLessThan(entry.excess);
 expect(entryWindow({...t,vertical:0})!.height).toBe(t.nominal);
 expect(entryWindow({...t,vy:NaN})).toBeUndefined();
 const base={...t,dt:.06,entry,lateral:0,speedMargin:4,flare:false};
 const trim=(x:typeof base)=>finalTrim({course:0,descent:0},x).descent;
 expect(trim(base)).toBeGreaterThan(.4);
 for(const change of [{speedMargin:0},{vertical:2},{vy:-5.5},{flare:true},{distance:410}])
  expect(trim({...base,...change})).toBe(0);
});

it('propagates approach height, station, speed and VSI into variable-cadence flare without resetting to nominal',()=>{
 const gs=84,dt=.06,slope=Math.tan(Math.PI/60),nominal=-gs*slope;
 for(const [height,initial] of [[12,3600],[18,1800],[6,900]])for(const bias of [.5,.65,.8])for(const lag of [1,2,3]){
  const st={course:0,descent:0},check={},trend=newContactTrend();
  let excess=height,vy=nominal,sink=vy,entered=false;
  for(let distance=initial;distance>0;distance-=gs*dt){
   const agl=15.24+distance*slope+excess;
   const rate=verifiedVertical(check,agl+6,vy-1.1,sink,dt,vy);
   const ad=adaptiveFlareEntry(sink,gs,agl)!;
   const plan=landingPlan(4006,76955,gs,0,0);
   updateContactTrend(trend,sink,gs,dt);
   const w=dynamicContact({height:agl,sink,speed:gs,along:-distance,length:4006},trend,plan);
   const room=assessContactForecast(w,4006,agl).mode==='within'?flareRoomSeconds(w,4006,gs):null;
   const entry=rate==null?undefined:entryWindow({distance,gs,vy:rate,vertical:-excess,nominal:ad.height});
   if(agl<(entry&&room!=null&&room>6?entry.height:ad.height)&&distance<ad.lookAhead){
    entered=true;
    expect(excess).toBeLessThan(height);
    for(const gain of [.94,1,1.06])for(const lift of [.9,1,1.1])for(const powerLag of [.8,1,1.2]){
     const r=model(gain,lift,powerLag,dt,true,true,-distance,true,{height:agl,vy,indicated:sink});
     expect(r.along).toBeGreaterThan(350);expect(r.along).toBeLessThan(600);
     expect(r.v).toBeGreaterThan(-220);expect(r.v).toBeLessThan(0);
     expect(r.ind).toBeGreaterThan(-250);expect(r.ind).toBeLessThan(0);
     expect(r.p).toBeGreaterThan(2);expect(r.maxP).toBeLessThan(6);
     expect(r.maxU).toBeLessThan(.8);expect(r.minQ).toBeGreaterThan(-.8);
    }
    break;
   }
   const term=rate==null?0:finalTrim(st,{dt,lateral:0,distance,vertical:-excess,gs,vy:rate,speedMargin:4,flare:false,entry}).descent;
   const base=precisionApproach({length:4006,gs,distance,vertical:-excess,sink,agl,ias:162,reference:158});
   const correction=Math.min(.95,base.correctionMps+term);
   sink+=(vy-sink)*dt;
   vy+=(nominal-excess/9-correction+bias-vy)*dt/lag;
   excess+=(vy-nominal)*dt;
   expect(excess).toBeGreaterThan(0);
  }
  expect(entered).toBe(true);
 }
});

it('isolates the clearance profile by entry and removes its authority when margin or feedback is lost',()=>{
 const base={height:20,vy:-4.5,along:5,gs:84,aimM:500,pitch:1.2,rate:.1,load:1,previous:.25,
  room:12,speedMargin:3,dt:.06};
 const state:Parameters<typeof motionCommand>[0]={};
 motionCommand(state,base);
 expect(state.profileWeight).toBe(1);
 const excess=state.entryExcessM;
 motionCommand(state,{...base,along:150,height:14,vy:-4.2});
 expect(state.entryExcessM).toBe(excess);
 expect(Math.abs(state.accelerationResidual!)).toBeLessThanOrEqual(.4);
 for(const change of [{speedMargin:-2},{room:4},{rate:-1.6},{pitch:6}]){
  motionCommand(state,{...base,...change});
  expect(state.profileWeight).toBe(0);
 }
 expect(motionCommand(state,{...base,vy:NaN})).toBeNull();
 expect(state.accelerationResidual).toBeUndefined();
 expect(state.entryExcessM).toBeUndefined();
 motionCommand(state,{...base,height:2});
 expect(state.profileWeight).toBe(0);
});

it('prevents a fallback pull-up on shallow SDK closure and restores control on renewed sink',()=>{
 const start=.5292778;
 const sample={dt:.062561,height:1.19338,start:27.662,sink:-1.204,target:-.93,pitch:3.8448,
  rate:-.695,g:1.0384,ias:160.8,reference:158,power:.269,command:start,normalLanding:true,
  previousRequest:{pitch:start,power:.16},runwayRoomSec:null,closingWithoutTrend:true};
 function step(vy:number,closingWithoutTrend=true){
  return measuredFlare(newFlareResponse(),{...sample,closingWithoutTrend,motion:{vy,along:443,gs:83,aimM:500}}).command;
 }
 expect(step(-.464)).toBeLessThanOrEqual(start);
 expect(step(-.464,false)).toBeGreaterThan(start);
 expect(step(-1.3)).toBe(step(-1.3,false));
 expect(step(-1.3)).toBeGreaterThan(start);
});
