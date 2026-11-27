export const HOT = {center:[7.95,-2.95], length:10.15, depth:1.48, turn:0};
export const CASHIER = {center:[14.65,4.68], length:2.35, depth:1.3, turn:-Math.PI/2};
const coldOutline=[[14.65,5.96],[14.65,7.31],[11.58,8.53],[11.58,10.07]];
export const COLD_COUNTERS=coldOutline.slice(1).map(([x,z],i)=>{
  const [a,b]=coldOutline[i];
  return {center:[(a+x)/2,(b+z)/2],length:Math.hypot(x-a,z-b),depth:.8,turn:Math.atan2(b-z,x-a)};
});
export const COLD_HANDOFF={customer:[13.64,6.66],back:[15.06,6.66],front:[14.16,6.66]};
export const PICKUP = {center:[14.02,-2.95], length:1.75, depth:1.48, turn:0, customer:[14.02,-1.65]};
export const HOT_STATION_X={fryer:7.06,grill:9.47,assembly:11.62};
export const COLLECTION_POINTS={pickup:PICKUP.customer,cold:COLD_HANDOFF.customer,drink:[-2.6,-7.9],
  ...Object.fromEntries(Object.entries(HOT_STATION_X).map(([name,x])=>[name,[x,-1.65]]))};
export const SIDE_ENTRY = {door:[17,1.38], inside:[16.44,1.38]};
export const MIDDLE_ENTRY = {door:[HOT.center[0],10.23], inside:[HOT.center[0],9.88]};
export const OUTDOOR_ENTRY = {door:[.17,2.55]};
export const ENTRIES = [MIDDLE_ENTRY,SIDE_ENTRY];

export function cashierPosition(index,worker=false) {
  const row=Math.floor(index/3);
  return [worker?15.95+row*.58:13.29-row*.64, CASHIER.center[1]+(index%3-1)*.79];
}
