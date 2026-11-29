const {syntheticFixture}=require('./residence-harness.cjs');
module.exports=function longFixture(){
 const data=syntheticFixture(),row=key=>data.records.find(r=>r.key===key).value;
 const prose='这是一段用于隔离验收的长聊天。我们把今天的晚饭、窗边的花和一起整理的书慢慢聊完，也保留每一段原文，检查翻阅记录以后是否还能回到刚才的位置。';
 for(const [scope,count]of [['main',640],['side',520],['long-side',880]]){
  const chat=row('rp_hub_chat_char-a'+(scope==='main'?'':'__branch__'+scope));
  for(let i=chat.length;i<count;i++){
   const isSelf=i%2===0;
   const card=!isSelf&&i%40===39;
   chat.push({id:'long-'+scope+'-'+i,role:isSelf?'user':'assistant',isSelf,
    content:card?'```html\n<!doctype html><html><body><section style="margin:0;padding:18px;font:17px/1.8 system-ui;color:#293E52"><h3>合成长聊天卡片 · '+scope+' · '+i+'</h3><p>'+prose.repeat(3)+'</p><p>仅用于本地显示与来源保护检查。[M3]</p></section></body></html>\n```':`${scope} · 合成第${i+1}条\n\n${prose.repeat(isSelf?2:5)}${isSelf?'':'[M3]'}`,
    shouldAnimate:false,skipReveal:true});
  }
 }
 row('rp_hub_branches_char-a').activeBranchId='long-side';
 return data;
};
