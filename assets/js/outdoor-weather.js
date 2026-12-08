// City centres only. Weather lookups carry no PWA identifiers or conversation data.
(function (root) {
    'use strict';
    const presets = [
        ['深圳',22.54,114.06], ['广州',23.13,113.26], ['北京',39.90,116.41],
        ['上海',31.23,121.47], ['杭州',30.27,120.15], ['成都',30.57,104.07],
        ['武汉',30.59,114.31], ['重庆',29.56,106.55], ['香港',22.32,114.17]
    ].map(([name,lat,lon]) => ({name,lat,lon}));
    const validCity = c => c && typeof c.name === 'string' && /^[\p{L}\p{M}\d ·.'（）()-]{1,60}$/u.test(c.name)
        && Number.isFinite(c.lat) && Math.abs(c.lat)<=90 && Number.isFinite(c.lon) && Math.abs(c.lon)<=180;
    const ttl = 30 * 60 * 1000;
    const labels = {0:'晴',1:'大致晴朗',2:'局部多云',3:'阴',45:'雾',48:'雾凇',51:'轻微毛毛雨',53:'毛毛雨',55:'浓毛毛雨',56:'轻微冻毛毛雨',57:'冻毛毛雨',61:'小雨',63:'中雨',65:'大雨',66:'轻微冻雨',67:'冻雨',71:'小雪',73:'中雪',75:'大雪',77:'雪粒',80:'小阵雨',81:'阵雨',82:'强阵雨',85:'小阵雪',86:'强阵雪',95:'雷暴',96:'雷暴伴冰雹',99:'强雷暴伴冰雹'};
    const inRange = (v,min,max) => Number.isFinite(v) && v>=min && v<=max;
    function validReading(r) {
        return r && inRange(r.temp,-100,80) && inRange(r.feels,-140,120)
            && inRange(r.humidity,0,100) && Number.isInteger(r.code) && Object.hasOwn(labels,r.code)
            && Number.isSafeInteger(r.time) && r.time>0;
    }
    const cityKey = c => [c.name,c.lat,c.lon].join('|');
    const stamp = t => new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(t);
    async function readJSON(url) {
        const controller=new AbortController();
        const timer=setTimeout(()=>controller.abort(),6500);
        try {
            const response=await fetch(url,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'});
            if (!response.ok) throw new Error('HTTP '+response.status);
            return await response.json();
        } finally { clearTimeout(timer); }
    }
    async function searchCities(text) {
        const url=new URL('https://geocoding-api.open-meteo.com/v1/search');
        url.search=new URLSearchParams({name:text.trim(),language:'zh',count:'8'}).toString();
        const data=await readJSON(url);
        return (data.results || []).map(c=>({name:c.name,lat:c.latitude,lon:c.longitude,area:[c.admin1,c.country].filter(Boolean).join(' · ')})).filter(validCity);
    }
    function create(state, storage, load=readJSON, now=Date.now) {
        const key='shore_outdoor_weather_cache_v1';
        let pending=null,lastAttempt=-Infinity,generation=0;
        function select(value) {
            const city=validCity(value)?value:presets[0];
            generation++;pending=null;lastAttempt=-Infinity;
            Object.assign(state,{city:{name:city.name,lat:city.lat,lon:city.lon},reading:null,loading:false,failed:false});
            try {
                const saved=JSON.parse(storage.getItem(key));
                if(saved?.city===cityKey(city) && validReading(saved.reading) && saved.reading.time<=now()+60000
                    && inRange(saved.reading.fetched,1,now())) state.reading=saved.reading;
            } catch (_) { /* Storage may be unavailable. */ }
        }
        function fresh() {
            const r=state.reading;
            return !!r && inRange(now()-r.time,-60000,ttl-1) && inRange(now()-r.fetched,0,ttl-1);
        }
        function refresh() {
            if(pending) return pending;
            if(fresh() || now()-lastAttempt<60000) return;
            lastAttempt=now();
            const version=generation,city=state.city;
            state.loading=true;
            const url=new URL('https://api.open-meteo.com/v1/forecast');
            url.search=new URLSearchParams({latitude:city.lat,longitude:city.lon,current:'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code',timeformat:'unixtime'}).toString();
            pending=Promise.resolve().then(()=>load(url)).then(data=>{
                if(version!==generation)return;
                const c=data.current,u=data.current_units;
                if(!c || u?.temperature_2m!=='°C' || u.apparent_temperature!=='°C' || u.relative_humidity_2m!=='%' || u.time!=='unixtime') throw new Error('units');
                const reading={temp:c.temperature_2m,humidity:c.relative_humidity_2m,feels:c.apparent_temperature,code:c.weather_code,time:c.time*1000,fetched:now()};
                if(!validReading(reading) || reading.time>now()+60000 || (state.reading && reading.time<state.reading.time)) throw new Error('reading');
                state.reading=reading;state.failed=false;
                try {storage.setItem(key,JSON.stringify({city:cityKey(city),reading}));} catch (_) {}
            }).catch(()=>{if(version===generation)state.failed=true;}).finally(()=>{
                if(version===generation){state.loading=false;pending=null;}
            });
            return pending;
        }
        function context() {
            void refresh(); // A slow or failed weather service never delays chat.
            if(!fresh()) return '';
            const {temp,humidity,feels,code,time}=state.reading;
            return '现实城市室外天气（Open-Meteo，城市级估算）：'+state.city.name+'，'+labels[code]+'，'+temp+' °C，相对湿度 '+humidity+'%，体感 '+feels+' °C。数据时间 '+stamp(time)+'（北京时间）。只供主线参考；室内环境、身体感受、剧情时间地点以用户描述及剧情设定为准，无需主动播报。';
        }
        return {select,refresh,fresh,context};
    }
    const api={create,presets,searchCities,labels,stamp};
    if(typeof module==='object' && module.exports)module.exports=api;
    else root.ShoreOutdoorWeather=api;
})(typeof window==='undefined'?globalThis:window);
