const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const read=file=>readFileSync(join(__dirname,'../www',file),'utf8');

test('each dialog starts on its heading, not a control',()=>{
 const html=read('index.html');
 const dialogs=[...html.matchAll(/<dialog [^>]*aria-labelledby="([^"]+)"[^>]*>([\s\S]*?)<\/dialog>/g)];
 assert.equal(dialogs.length,(html.match(/<dialog /g)||[]).length);
 for(const [,heading,body] of dialogs){
  const markup=heading==='place-title' ? require('./source.cjs').source('app')+require('./source.cjs').source('pins') : body;
  assert.match(markup,new RegExp('<h2 id="'+heading+'" tabindex="-1" autofocus>'));
  assert.doesNotMatch(markup,/<(?:button|input|select|textarea)\b[^>]*\bautofocus/);
 }
});

test('station search resets a scrolled list and fits the visible keyboard viewport',()=>{
 const vm=require('node:vm');
 const nodes=new Map(),listeners=new Map(),classes=new Set(),props={};
 const $=key=>{
  if(!nodes.has(key))nodes.set(key,{value:'',addEventListener(){},showModal(){this.open=true},
   style:{setProperty:(key,value)=>props[key]=value},
   classList:{toggle:(key,on)=>on?classes.add(key):classes.delete(key)},setAttribute(){}});
  return nodes.get(key);
 };
 const station={...$('station'),dataset:{searchKind:'station'}};
 const viewport={height:320,offsetTop:50,addEventListener:(name,fn)=>listeners.set(name,fn)};
 const stations=JSON.parse(read('data/stations.json'));
 const context={MapViews:{recent(){},suggestions(list,rows){list.innerHTML=rows.map(r=>r.name).join(' ')}},$,window:{visualViewport:viewport},OfflineMap:{stations},state:{places:[]},
  document:{querySelectorAll:()=>[station]},readLocal:()=>[],esc:String,icon:()=>''};
 vm.runInNewContext(require('./source.cjs').source('search')+';initSearchDrawer()',context);
 $('#search').onclick();
 $('#search-suggestions').scrollTop=900;
 $('#drawer-query').value='마포';
 station.onclick();
 assert.equal($('#search-summary').textContent,'2개 결과');
 assert.match($('#search-suggestions').innerHTML,/마포역.*마포구청역/);
 assert.equal($('#search-suggestions').scrollTop,0);
 assert.ok(classes.has('compact-search'));
 assert.equal(props['--search-height'],'320px');
 assert.equal(props['--search-top'],'50px');
 viewport.height=812;listeners.get('resize')();
 assert.ok(!classes.has('compact-search'));
});
