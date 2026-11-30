// All archive QA and loopback preview records originate here, never from a browser profile.
const longFixture=require('../residence-long-fixture.cjs');
module.exports=function archiveFixture(){
    const data=longFixture(),records=new Map(data.records.map(r=>[r.key,r.value]));
    const main=records.get('rp_hub_chat_char-a');
    const texts=[
        '周六去海边以前，记得带上那本雾蓝色的速写簿。',
        '速写簿已经放进帆布袋里了。等潮水退下去，我们坐在木栈道的尽头，把那一小片银光画下来。',
        '那就约好啦。我带速写簿，你挑一个能看见白色灯塔的位置。',
        '等画室的窗帘晾干，我想把速写簿里那幅海景装裱起来。',
        '封底的小口袋里还有两张车票，我把它们夹进速写簿了。'
    ];
    [28,29,30,63,87].forEach((i,n)=>{
        const date=new Date(Date.UTC(2026,10,24+n,8,12));
        main[i]={id:'archive-main-'+i,role:n===0||n===2?'user':'assistant',name:n===0||n===2?'我':'画室主人',content:texts[n],
            ...(n!==0&&n!==2?{realTimeDisplay:{version:1,instant:date.getTime(),zone:'Asia/Shanghai',offsetMinutes:480,localMinute:'2026-11-'+(24+n)+'T16:12'}}:{})};
    });
    const side=records.get('rp_hub_chat_char-a__branch__side'),long=records.get('rp_hub_chat_char-a__branch__long-side');
    side[40]={id:'archive-main-29',role:'assistant',content:'只有在这个平行世界里，速写簿的封面才是月光紫。'};
    long[50]={role:'user',content:'没有编号的合成留言：那本速写簿也来到了另一片海岸。'};
    main[103]={role:'assistant',content:'```html\n<section><h3>潮汐手札</h3><p>速写簿夹着一片海玻璃。</p><script>window.archiveForbidden=true</script><img src="https://archive-forbidden.invalid/image"><span hidden>机密隐藏字样</span></section>\n```'};
    main[110]={id:'tail',role:'assistant',content:'<thinking>合成推理密词</thinking>'+'潮水'.repeat(4200)+'藏在页尾的灯塔'+'[M314]'};
    main[112]={id:'unicode',role:'user',content:'半角查询 ＡＢＣ 和 e\u0301 以及海螺🐚。',name:'我'};
    const books=records.get('rp_hub_characters')[0].worldInfo;
    books.push({comment:'速写簿',keys:['画室','海岸速写'],content:'珍藏于白沙湾画室。封皮是雾蓝色，内页留给旅途中的速写。',enabled:false});
    records.get('rp_hub_global_worldinfo').push({comment:'潮汐手札',keys:['潮汐','速写簿'],content:'每个世界都可以保留一册自己的手札。',enabled:true});
    for (const world of records.get('rp_hub_branches_char-a').branches.filter(b=>b.id!=='main')) {
        const rows=records.get('rp_hub_chat_char-a__branch__'+world.id);
        world.storyBoundary={version:1,owner:'char-a',world:world.id,from:'main',method:'fork',offset:2,
            anchor:{type:'id',role:rows[1].role,id:rows[1].id}};
    }
    return data;
};
