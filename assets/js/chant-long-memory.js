// One canonical exchange, including all bubbles. Archive projections never reach the summary adapter.
window.ChantLongMemory=(()=>{
 const channel='chant-native',prefix='chant:';
 function eligible(group){
   return group?.origin===channel&&group.world==='main'&&group.approved===true&&group.visibility==='household'&&typeof group.scope==='string'&&group.scope.length>0&&
     typeof group.id==='string'&&group.id.length>0&&Number.isInteger(group.revision)&&group.revision>0&&
     group.events?.length>0&&group.events.every(e=>['user','character'].includes(e.author)&&typeof e.id==='string'&&typeof e.text==='string');
 }
 function entryId(group){return prefix+group.id}
 async function prepare(group,current,engine){
   if(!eligible(group))return null;
   const id=entryId(group);
   if(current?.id===id&&current.chantSource.revision>=group.revision)return null;
   const transcript=group.events.map(e=>({id:e.id,author:e.author,sentAt:e.at,text:e.text}));
   const summary=await engine.summarize(transcript);
   if(!summary)return null;
   const packed=await engine.index(summary);
   return {id,turn:0,classicMemory:true,enabled:true,summary,sourceUserIds:[],sourceAssistantIds:[],
     timestamp:group.events.at(-1).at,sourceUserText:summary,...packed,
     chantSource:{id:group.id,revision:group.revision,channel,scope:group.scope,events:transcript.map(({text,...reference})=>reference)}};
 }
 // Reuse the ordinary secondary-memory envelope and its indexed leaves. Never group by mainline turn.
 async function compact(records,size,permitted,engine){
   const leaves=records.filter(m=>m.enabled!==false&&m.chantSource?.channel===channel&&!m.secondaryCompressed&&permitted(m))
     .sort((a,b)=>a.timestamp-b.timestamp||a.id.localeCompare(b.id));
   if(leaves.length<size||size<2)return null;
   const group=leaves.filter(m=>m.chantSource.scope===leaves[0].chantSource.scope).slice(0,size);
   if(group.length!==size)return null;
   const summary=await engine(group);
   if(!summary||!group.every(permitted))return null;
   return {id:'chant-group:'+group[0].id,turn:0,enabled:true,classicMemory:true,secondaryCompressed:true,
     timestamp:group.at(-1).timestamp,summary,sourceMemories:group,sourceUserIds:[],sourceAssistantIds:[],
     chantSource:{kind:'group',channel,scope:group[0].chantSource.scope}};
 }
 // A replacement or tombstone invalidates any compression that still covers the old revision.
 function detach(records,id){
   return records.flatMap(m=>m.id===id?[]:m.sourceMemories?.some(s=>s.id===id)?m.sourceMemories.filter(s=>s.id!==id):[m]);
 }
 return {eligible,entryId,prepare,compact,detach};
})();
