(() => {
  const center=[50.42395,3.38656];
  const bar=document.createElement('section');bar.className='radius-bar';bar.setAttribute('aria-label','Zone de découverte');
  bar.innerHTML='<div><strong>Autour de Hasnon</strong><p>Publications, sorties et groupes · distance à vol d’oiseau</p></div><label for="discovery-radius">Rayon <output id="radius-value">20 km</output></label><input id="discovery-radius" type="range" min="1" max="200" step="1" value="20"><label class="radius-all"><input id="radius-unlimited" type="checkbox"> Sans limite</label>';
  bar.classList.add('radius-settings-source');document.querySelector('main').prepend(bar);
  const input=bar.querySelector('input[type="range"]'), unlimited=bar.querySelector('input[type="checkbox"]'), output=bar.querySelector('output');
  try { const saved=JSON.parse(localStorage.getItem('motr-discovery-radius'));if(saved){input.value=Math.max(1,Math.min(200,Number(saved.km)||20));unlimited.checked=saved.unlimited===true;} } catch(_){}
  const distance=(lat,lng)=>{const r=x=>x*Math.PI/180,a=Math.sin(r(lat-center[0])/2)**2+Math.cos(r(center[0]))*Math.cos(r(lat))*Math.sin(r(lng-center[1])/2)**2;return 12742*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));};
  const groups={ 'Porte du Hainaut Sportives':[50.42395,3.38656,'Hasnon'], 'JDM Hauts-de-France':[50.6292,3.0573,'Lille'], 'Virées du dimanche':[50.374,3.427,'secteur de Wallers'] };
  const outings=document.createElement('section');outings.className='discovery-outings';outings.innerHTML='<h2>Sorties et événements près de toi</h2><p class="map-note">Exemples de démonstration autour de Hasnon.</p><div class="outing-results"></div>';
  document.querySelector('#feed .feed').before(outings);
  for(const outing of window.motrOutings||[]){const button=document.createElement('button');button.className='discovery-link';button.textContent=outing.name+' · '+outing.time+' →';Object.assign(button.dataset,{radiusItem:'outing',lat:String(outing.lat),lng:String(outing.lng)});button.onclick=()=>window.motrOpenOuting(outing,button);outings.querySelector('.outing-results').append(button);}
  const zones=[document.querySelector('#feed .feed'),document.querySelector('#group-list'),outings.querySelector('.outing-results'),document.querySelector('#group-detail-dialog .group')];
  const messages=new Map();
  function apply(){
    output.textContent=unlimited.checked?'Sans limite':input.value+' km';input.disabled=unlimited.checked;
    document.querySelectorAll('#feed .feed > .post').forEach(post=>{post.dataset.radiusItem='post';if(post.dataset.postKey==='emma-cotiere'){post.dataset.lat='45.764';post.dataset.lng='4.8357';}});
    document.querySelectorAll('#group-list > .group').forEach(group=>{group.dataset.radiusItem='group';const info=groups[group.querySelector('h2')?.textContent];if(info){group.dataset.lat=info[0];group.dataset.lng=info[1];group.dataset.area=info[2];}});
    document.querySelectorAll('[data-radius-item]').forEach(item=>{
      const known=item.dataset.lat!==undefined && item.dataset.lng!==undefined && Number.isFinite(Number(item.dataset.lat)) && Number.isFinite(Number(item.dataset.lng));
      const km=known?distance(Number(item.dataset.lat),Number(item.dataset.lng)):null;
      item.hidden=!unlimited.checked && (km===null || km>Number(input.value));
      item.title=km===null?'Localisation non renseignée':`${km.toFixed(1).replace('.',',')} km de Hasnon${item.dataset.area?' · '+item.dataset.area:''}`;
    });
    zones.forEach(zone=>{const items=[...zone.querySelectorAll('[data-radius-item]')],shown=items.filter(item=>!item.hidden).length,unknown=items.filter(item=>!item.dataset.lat).length;
      let note=messages.get(zone);if(!note||!note.isConnected){note=document.createElement('p');note.className='radius-results';note.setAttribute('role','status');zone.append(note);messages.set(zone,note);}
      const text=(shown?`${shown} résultat${shown>1?'s':''}`:'Aucun résultat dans cette zone. Élargis le rayon ou choisis « Sans limite ».')+(unknown&&!unlimited.checked?` · ${unknown} contenu${unknown>1?'s':''} sans localisation masqué${unknown>1?'s':''}.`:'');
      if(note.textContent!==text)note.textContent=text;
    });
  }
  const change=()=>{try{localStorage.setItem('motr-discovery-radius',JSON.stringify({km:Number(input.value),unlimited:unlimited.checked}));}catch(_){}apply();};
  input.addEventListener('input',change);unlimited.addEventListener('change',change);
  apply();
  const observer=new MutationObserver(apply);
  zones.forEach(zone=>observer.observe(zone,{childList:true,subtree:true}));
})();
