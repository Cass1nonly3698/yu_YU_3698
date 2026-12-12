'use strict';
const ChantTime=(()=>{
 function zone(){return Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'}
 function parts(at,tz){
  const p=new Intl.DateTimeFormat('en-GB',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(at);
  return Object.fromEntries(p.map(x=>[x.type,x.value]));
 }
 function day(p){return Date.UTC(+p.year,p.month-1,+p.day)/86400000}
 function label(at,full=false,now=Date.now(),tz=zone()){
  if(!Number.isFinite(at))return '';
  const p=parts(at,tz),today=parts(now,tz),diff=day(today)-day(p),hm=p.hour+':'+p.minute;
  if(!diff)return hm;
  const date=diff===1?'昨天':(today.year!==p.year?p.year+'年':'')+(+p.month)+'月'+(+p.day)+'日';
  return full?date+' '+hm:date;
 }
 function starts(current,previous,tz=zone()){
  if(!Number.isFinite(current))return false;
  return !Number.isFinite(previous)||Math.abs(current-previous)>=300000||day(parts(current,tz))!==day(parts(previous,tz));
 }
 return {zone,label,starts};
})();
