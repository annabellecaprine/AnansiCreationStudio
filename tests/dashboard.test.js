const assert=require('assert'),fs=require('fs');
const html=fs.readFileSync('dashboard/index.html','utf8');
for(const s of ['Stories','Projects / Assembly','Launchpad','Metrics','fountain-pen spider logo','dashboard-launchpad'])assert(html.includes(s),s);
assert(html.includes('class="emblem-img"'),'compact emblem branding on work screens');
assert(html.includes('body[data-screen="stories"] main,body[data-screen="projects"] main{max-width:min(1680px'),'Stories and Projects use the wide work surface');
console.log('dashboard frame ok');

// Both static entry points must serve the same menu and route controller.
assert.equal(fs.readFileSync('index.html','utf8'),html);
assert.equal((html.match(/class="splash-card"/g)||[]).length,6);
assert.equal((html.match(/class="fed-card" href=/g)||[]).length,5);
assert.equal((html.match(/class="standing"/g)||[]).length,1);
assert(!html.includes("classList.add('on-splash')"));
assert(!html.includes("classList.add('on-settings')"));

// Compile the real controller, not a separate reimplementation.
const vm=require('node:vm');
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
for(const script of scripts)new vm.Script(script);
const controller=scripts.find(s=>s.includes('function showScreen('));
assert(controller);
function element(dataset={}){
 const events={};
 return {dataset,hidden:false,children:[],attrs:{},events,
  addEventListener(name, fn){if(events[name])throw Error('duplicate event');events[name]=fn},
  setAttribute(name,val){this.attrs[name]=val},
  prepend(el){this.children.unshift(el)},
  focus(){},
  click(){events.click?.({})},
  querySelector(selector){return selector==='[data-back-dashboard]'?this.children.find(c=>'backDashboard' in c.dataset):null}
 };
}
function runController(host){
 const ids=['stories','projects','launchpad','metrics','utilities','settings'];
 const tiles=ids.map(tab=>element({tab})),panels=ids.slice(0,5).map(panel=>element({panel})),tabs=ids.slice(0,4).map(tab=>element({tab}));
 const links=['Forge','Gallery','Composer','Writer','Workbench'].map(n=>element({pagesPath:'/Anansi'+n+'/'}));
 const splash=element(),header=element(),nav=element(),main=element(),settings=element(),footer=element(),body=element();
 splash.querySelectorAll=s=>s==='button[data-tab]'?tiles:links;
 nav.querySelectorAll=()=>tabs;main.querySelectorAll=()=>panels;
 const doc={body, getElementById:id=>({'splash':splash,'settings-page':settings,'workspace-footer':footer})[id],
  querySelector:sel=>({'header':header,'nav[role="tablist"]':nav,'main':main})[sel],createElement:()=>element()};
 vm.runInNewContext(controller,{document:doc,location:{hostname:host},window:{scrollTo(){}},matchMedia:()=>({matches:true})});
 assert.equal(body.dataset.screen,'splash');
 assert.equal(splash.hidden,false);assert.equal(main.hidden,true);assert.equal(settings.hidden,true);
 for(const tile of tiles){
  tile.click();const screen=tile.dataset.tab,settingsOn=screen==='settings';
  assert.equal(body.dataset.screen,screen);assert(splash.hidden);
  assert.equal(main.hidden,settingsOn);assert.equal(settings.hidden,!settingsOn);
  if(!settingsOn){assert.equal(panels.filter(p=>!p.hidden).length,1);
    assert.equal(panels.find(p=>!p.hidden).dataset.panel,screen);}
  const page=settingsOn?settings:main;
  page.querySelector('[data-back-dashboard]').click();
  assert.equal(body.dataset.screen,'splash');assert(!splash.hidden&&main.hidden&&settings.hidden);
 }
 if(host==='annabellecaprine.github.io')assert(links.every(l=>l.href===l.dataset.pagesPath));
 else assert(links.every(l=>l.href===undefined));
}
runController('annabellecaprine.github.io');
runController('anansicreationstudio.com');
console.log('splash controller and route checks ok');
