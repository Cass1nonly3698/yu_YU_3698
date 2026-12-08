window.ShoreWeatherMeter = {
    props: { weather:Object, service:Object, saving:Boolean },
    emits:['city'],
    setup(props,{emit}) {
        const {ref,onMounted,onBeforeUnmount}=Vue;
        const expanded=ref(false),query=ref(''),results=ref([]),note=ref(''),tick=ref(0);
        const api=window.ShoreOutdoorWeather;
        let serial=0,timer;
        function update() { tick.value++;void props.service.refresh(); }
        function toggle(){ expanded.value=!expanded.value;update(); }
        async function search() {
            const id=++serial,term=query.value.trim();
            results.value=[];note.value='';
            if(!term)return;
            note.value='正在查找…';
            try {
                const found=await api.searchCities(term);
                if(id!==serial || query.value.trim()!==term)return;
                results.value=found;note.value=found.length?'':'没有找到这座城市';
            } catch (_) {if(id===serial)note.value='城市查询暂时不可用，可选用列表里的城市';}
        }
        function choose(city){if(city){serial++;emit('city',city);query.value='';results.value=[];note.value='';}}
        onMounted(()=>{update();timer=setInterval(()=>tick.value++,15000);});
        onBeforeUnmount(()=>{serial++;clearInterval(timer);});
        return {expanded,query,results,note,toggle,search,choose,api,clearResults(){serial++;results.value=[];note.value='';},
            fresh:Vue.computed(()=>{void tick.value;return props.service.fresh();})};
    },
    template:`<section class="shore-weather" aria-label="城市室外天气">
      <button class="weather-face" type="button" @click="toggle" :aria-expanded="expanded" aria-label="展开或收起室外天气">
        <span class="weather-place">{{weather.city.name}}<small>室外{{weather.reading && !fresh?' · 旧数据':''}}</small></span>
        <span class="weather-measure"><svg viewBox="0 0 16 24" aria-hidden="true"><path d="M6 14V5a2.5 2.5 0 0 1 5 0v9a5 5 0 1 1-5 0Z"/><path d="M8.5 9v8"/></svg>{{weather.reading?.temp ?? '—'}}<small>°C</small></span>
        <span class="weather-measure"><svg viewBox="0 0 20 24" aria-hidden="true"><path d="M10 2C8 7 3 12 3 16a7 7 0 0 0 14 0c0-4-5-9-7-14Z"/></svg>{{weather.reading?.humidity ?? '—'}}<small>%</small></span>
      </button>
      <div v-if="expanded" class="weather-detail">
        <p v-if="weather.reading">{{api.labels[weather.reading.code]}} · 体感 {{weather.reading.feels}} °C</p>
        <p v-if="weather.reading" class="weather-meta">{{fresh?'数据时间':'上次数据 · 已过期'}} {{api.stamp(weather.reading.time)}} 北京时间</p>
        <p v-if="weather.loading || weather.failed || !weather.reading" role="status">{{weather.loading?'正在获取室外天气…':weather.failed?'天气连接失败':'暂无天气读数'}}</p>
        <label>切换城市<select aria-label="切换城市" :disabled="saving" :value="weather.city.name" @change="choose(api.presets.find(c=>c.name===$event.target.value))"><option v-if="!api.presets.some(c=>c.name===weather.city.name)">{{weather.city.name}}</option><option v-for="c in api.presets" :key="c.name">{{c.name}}</option></select></label>
        <form @submit.prevent="search"><input v-model="query" @input="clearResults" placeholder="其他城市" aria-label="查找其他城市" maxlength="50"><button :disabled="!query.trim()">查找</button></form>
        <small role="status">{{note}}</small><button v-for="c in results" type="button" :disabled="saving" :key="c.lat+','+c.lon" @click="choose(c)">{{c.name}} · {{c.area}}</button>
        <small class="weather-credit">天气数据 · <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a> · 地名 <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a></small>
      </div></section>`
};
