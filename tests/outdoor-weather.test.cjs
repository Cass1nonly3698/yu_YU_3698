const {test}=require('node:test');
const assert=require('node:assert/strict');
const weather=require('../assets/js/outdoor-weather.js');
function fixture() {
    let t=Date.now(),calls=0,load;
    const data=()=>({current:{time:Math.floor(t/1000),temperature_2m:21,relative_humidity_2m:72,apparent_temperature:22,weather_code:2},
        current_units:{time:'unixtime',temperature_2m:'°C',relative_humidity_2m:'%',apparent_temperature:'°C'}});
    const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};
    const make=()=>{const s={};const service=weather.create(s,storage,u=>{calls++;return load(u);},()=>t);service.select();return {s,...service};};
    load=data;
    return {make,data,setLoad:f=>load=f,advance:d=>t+=d,calls:()=>calls};
}
test('深圳、并发去重、30分钟缓存和刷新后复用；过期和断网仅展示带时间的旧数据',async()=>{
    const f=fixture(),w=f.make();assert.equal(w.s.city.name,'深圳');assert.equal(w.context(),'');
    await Promise.all([w.refresh(),w.refresh()]);assert.match(w.context(),/深圳.*局部多云.*21 °C.*72%/);
    const next=f.make();f.advance(29*60000);await next.refresh();assert.equal(f.calls(),1);
    f.advance(60000+1000);f.setLoad(()=>{throw Error('offline')});
    assert.equal(next.context(),'');await next.refresh();assert.equal(next.s.failed,true);
    assert.equal(next.s.reading.temp,21);assert.equal(next.fresh(),false);assert.equal(f.calls(),2);
});
test('同城旧响应不覆盖新读数；切换城市时丢弃慢响应、不给新城市继承旧天气',async()=>{
    const f=fixture(),w=f.make();let done;
    f.setLoad(()=>new Promise(ok=>{done=ok;}));const old=w.refresh();await Promise.resolve();
    w.select(weather.presets[3]);f.setLoad(()=>({...f.data(),current:{...f.data().current,temperature_2m:12}}));
    await w.refresh();done(f.data());await old;assert.match(w.context(),/上海.*12 °C/);
    f.advance(31*60000);f.setLoad(()=>({...f.data(),current:{...f.data().current,time:1}}));
    await w.refresh();assert.equal(w.s.reading.temp,12);assert.equal(w.s.failed,true);
});
test('错误单位、缺字段、超前数据或供应商返回旧数据不会向主线提供实时天气',async()=>{
 for(const alter of [r=>r.current_units.time='iso8601',r=>r.current.relative_humidity_2m=null,r=>r.current.time+=99999,r=>r.current.time-=86400]){
    const f=fixture(),w=f.make();f.setLoad(()=>{const r=f.data();alter(r);return r;});await w.refresh();assert.equal(w.context(),'');
 }
});
