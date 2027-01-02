/* Pin -> news card, across the cross-origin globe boundary. News remains host-owned. */
(() => {
  'use strict';
  const model=MagenNewsPins, $=id=>document.getElementById(id);
  let openId=null, index=0, anchor=null, painted='';
  function hydrateSelection(){
    if(selectedEventZone&&!selectedEventZone.newsEvent){
      const e=feedEvents.find(e=>e.lat===selectedEventZone.lat&&e.lon===selectedEventZone.lon&&e.loc===selectedEventZone.label);
      if(e)selectedEventZone.newsEvent=e;
    }
  }
  function groups(){
    hydrateSelection();
    const matching=feedEvents.filter(e=>MagenSettingsAudit.newsMatches(e));
    if(selectedEventZone){
      if(!selectedEventZone.newsEvent)return [];
      const chosen=selectedEventZone.newsEvent;
      const group=model.groupEvents([chosen,...matching.filter(e=>e.lat===chosen.lat&&e.lon===chosen.lon)])[0];
      if(!group)return [];
      const key=model.storyKey(chosen);group.events.sort((a,b)=>(model.storyKey(a)===key?-1:0)-(model.storyKey(b)===key?-1:0));
      return [group];
    }
    return activeState.osint?model.groupEvents(matching).slice(0,12):[];
  }
  function close(){$('news-pin-bubble')?.remove();openId=null;index=0;painted='';}
  function button(text,label,action){const b=make('button','btn',text);b.type='button';b.setAttribute('aria-label',label);b.addEventListener('click',action);return b;}
  function render(){
    const group=groups().find(g=>g.clientId===openId);
    if(!group||!group.events.length){close();return false;}
    index=Math.max(0,Math.min(index,group.events.length-1));
    const news=group.events[index],total=group.events.length;
    const signature=JSON.stringify([openId,index,total,model.storyKey(news),selectedNewsZone]);
    let el=$('news-pin-bubble');
    if(!el){el=make('section');el.id='news-pin-bubble';el.setAttribute('role','dialog');el.setAttribute('aria-label','News at this place');el.tabIndex=-1;document.body.append(el);}
    if(signature!==painted){
      painted=signature;
      const focused=el.contains(document.activeElement)?document.activeElement.getAttribute('aria-label'):null;
      const head=make('div','pin-head'),place=make('strong','',group.label);place.dir='auto';
      const shut=make('button','icon-btn');shut.type='button';shut.setAttribute('aria-label','Close report');shut.append(iconNode('close'));shut.addEventListener('click',close);
      head.append(place,shut);
      const meta=make('div','feed-meta'),source=make('b','',news.src||'Unknown source');source.dir='auto';
      meta.append(source,make('span','spacer'),clockNode(news.ts),'·',agoNode(news.ts));
      const text=make('div','pin-text',MagenSituation.cleanText(news.text));text.dir='auto';
      el.replaceChildren(head,meta,text,make('p','hint','One source. Not independently verified.'));
      const original=model.validNewsLink(news.link),url=original||model.validNewsLink(getSrcLink(news.src||''));
      if(url){const link=make('a','text-btn',original?'Open original':'Open channel');link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.append(iconNode('out'));el.append(link);}
      if(total>1){
        const pager=make('div','pin-pager'),prev=button('Newer','Newer report',()=>{index--;render();}),next=button('Older','Older report',()=>{index++;render();});
        prev.disabled=index===0;next.disabled=index===total-1;
        pager.append(prev,make('span','',(index+1)+' of '+total),next);el.append(pager);
      }
      el.scrollTop=0;
      if(focused!==null)([...el.querySelectorAll('button:not(:disabled)')].find(b=>b.getAttribute('aria-label')===focused)||el).focus({preventScroll:true});
    }
    // Phones use a fixed sheet (CSS). Larger screens place the card beside its pin.
    const rect=$('globe3d').getBoundingClientRect(),width=el.offsetWidth,height=el.offsetHeight;
    const x=rect.left+(anchor?anchor.x:0.5)*rect.width,y=rect.top+(anchor?anchor.y:0.5)*rect.height;
    el.style.left=Math.max(rect.left+12,Math.min(x-width/2,innerWidth-width-12))+'px';
    el.style.top=Math.max(rect.top+12,Math.min(y-height-30>=rect.top+12?y-height-30:y+30,innerHeight-height-12))+'px';
    return true;
  }
  function open(clientId,screenX,screenY){
    if(!groups().some(g=>g.clientId===clientId))return false;
    const inside=v=>Number.isFinite(v)&&v>=0&&v<=1;
    openId=clientId;index=0;painted='';anchor=inside(screenX)&&inside(screenY)?{x:screenX,y:screenY}:null;
    const shown=render();if(shown)$('news-pin-bubble').focus({preventScroll:true});return shown;
  }
  const oldFly=flyToEvent;
  window.flyToEvent=(lat,lon,text,src,loc,newsEvent=null)=>{close();oldFly(lat,lon,text,src,loc,newsEvent);};
  const oldRender=renderFeed;
  window.renderFeed=()=>{hydrateSelection();oldRender();if(openId)render();};
  const oldToggle=toggleGlobe3d;
  window.toggleGlobe3d=()=>{close();oldToggle();};
  window.addEventListener('message',ev=>{
    const frame=$('globe3d');
    if(ev.origin!==GLOBE3D_ORIGIN||ev.source!==frame.contentWindow||!ev.data)return;
    if(ev.data.type==='gev:annotation-selected'&&typeof ev.data.clientId==='string')open(ev.data.clientId,ev.data.screenX,ev.data.screenY);
  });
  window.addEventListener('keydown',e=>{if(e.key==='Escape'&&openId){e.preventDefault();close();}},true);
  window.addEventListener('resize',()=>{if(openId)render();});
  hydrateSelection();
  if(selectedEventZone?.newsEvent)globe3dPush();
  window.MagenNewsBubbles={groups,open,close};
})();
