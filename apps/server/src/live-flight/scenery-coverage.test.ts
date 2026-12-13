import { expect, it } from 'vitest';
import { routeSceneryTiles } from './surface';
it('includes every intermediate centerline tile between sparse route fixes',()=>{
 const a=routeSceneryTiles([{lat:1.2,lon:.2},{lat:1.2,lon:3.7}]);
 expect(a.tiles.map(t=>t.lon).sort((a,b)=>a-b)).toEqual([0,1,2,3]);
 expect(a.invalidPoints).toBe(0);
});
it('handles date-line crossing without including the opposite hemisphere',()=>{
 const a=routeSceneryTiles([{lat:1.2,lon:179.5},{lat:1.2,lon:-178.5}]);
 expect(a.tiles.map(t=>t.lon).sort((a,b)=>a-b)).toEqual([-180,-179,179]);
});
it('does not join across invalid fixes or silently report them as coverage',()=>{
 const a=routeSceneryTiles([{lat:1.2,lon:.2},{lat:NaN,lon:1.5},{lat:1.2,lon:3.7}]);
 expect(a.invalidPoints).toBe(1);
 expect(a.tiles.map(t=>t.lon).sort((a,b)=>a-b)).toEqual([0,3]);
});
