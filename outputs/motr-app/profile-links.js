(() => {
  const profile = document.getElementById('person-profile');
  const groupDialog = document.getElementById('group-detail-dialog');
  const outings = [
    {name:'Balade de la Scarpe', time:'Dimanche · 10 h', group:'Porte du Hainaut Sportives', place:'Hasnon — point de rendez-vous à confirmer', description:'Une balade entre passionnés sur les routes de la Scarpe.'},
    {name:'Afterwork à Saint-Amand', time:'Jeudi · 19 h', group:'Porte du Hainaut Sportives', place:'Saint-Amand-les-Eaux — point de rendez-vous à confirmer', description:'Un rendez-vous convivial pour découvrir les voitures et échanger avec le groupe.'},
    {name:'Virée en Pévèle', time:'Dimanche · 10 h', group:'Virées du dimanche', place:'Départ dans le secteur de Hasnon — lieu à confirmer', description:'Une sortie sur les petites routes de la Pévèle, ouverte aux passionnés du groupe.'},
    {name:'Balade du Hainaut', time:'Samedi · 14 h', group:'Porte du Hainaut Sportives', place:'Secteur de Hasnon — point de rendez-vous à confirmer', description:'Une découverte des routes du Hainaut avec les membres du groupe.'}
  ];
  const coordinates=[[50.440,3.407],[50.4473,3.437],[50.398,3.335],[50.453,3.511]];
  outings.forEach((outing,index)=>{[outing.lat,outing.lng]=coordinates[index];});
  window.motrOutings=outings;
  const dialog = document.createElement('dialog');
  dialog.className='dialog-wide';
  dialog.setAttribute('aria-labelledby','outing-title');
  dialog.innerHTML='<section class="dialog-content"><div class="dialog-head"><div><span class="pill">Sortie de démonstration</span><h2 id="outing-title"></h2></div><button class="close-dialog" aria-label="Fermer la sortie">×</button></div><p id="outing-time"></p><p class="intro" id="outing-place"></p><p class="intro" id="outing-description"></p><h3 style="margin-top:22px">Groupe organisateur</h3><button class="discovery-link" id="outing-group"></button><p class="map-note">Les détails et horaires de cet exemple sont fictifs.</p></section>';
  document.body.append(dialog);
  dialog.querySelector('.close-dialog').addEventListener('click',()=>dialog.close());
  function groupByName(name) {
    return [...document.querySelectorAll('#group-list > .group')].find(card=>card.querySelector('h2')?.textContent.trim()===name);
  }
  function openGroup(name, origin) {
    const card=groupByName(name);
    if(!card) return;
    card.click();
    groupDialog.addEventListener('close',()=>origin?.focus(),{once:true});
  }
  function openOuting(outing, origin) {
    dialog.querySelector('#outing-title').textContent=outing.name;
    dialog.querySelector('#outing-time').textContent=outing.time;
    dialog.querySelector('#outing-place').textContent=outing.place;
    dialog.querySelector('#outing-description').textContent=outing.description;
    const button=dialog.querySelector('#outing-group');
    button.textContent=outing.group+' →';
    button.onclick=()=>openGroup(outing.group,button);
    dialog.showModal();
    dialog.addEventListener('close',()=>origin?.focus(),{once:true});
  }
  window.motrOpenOuting=openOuting;
  function enhanceProfile() {
    const membership=profile.querySelectorAll('.garage-mini-info p')[1];
    if(membership && !membership.querySelector('button')) {
      const name=membership.textContent.replace(/^Membre de /,'');
      if(groupByName(name)) {
        const button=document.createElement('button'); button.className='discovery-link';
        button.textContent='Groupe · '+name+' →';
        button.onclick=()=>openGroup(name,button);
        membership.replaceChildren(button);
      }
    }
    const section=profile.querySelector('.group');
    if(section && !section.querySelector('button')) {
      const title=section.querySelector('h2')?.textContent.split(' · ')[0];
      const outing=outings.find(item=>item.name===title);
      if(outing) {
        const button=document.createElement('button'); button.className='discovery-link outing-link';
        button.textContent=outing.name+' · '+outing.time+' →';
        button.onclick=()=>openOuting(outing,button);
        section.querySelector('h2').replaceWith(button);
        section.querySelector('p').textContent='Voir le rendez-vous et le groupe organisateur.';
      }
    }
  }
  new MutationObserver(enhanceProfile).observe(profile,{childList:true});
  new MutationObserver(()=>{
    if(!groupDialog.open)return;
    const name=document.getElementById('group-detail-name').textContent;
    const section=groupDialog.querySelector('.group');
    section.replaceChildren();
    const title=document.createElement('h3');title.textContent='Sorties du groupe';section.append(title);
    const matches=outings.filter(item=>item.group===name);
    matches.forEach(outing=>{
      const button=document.createElement('button');button.className='discovery-link';
      button.textContent=outing.name+' · '+outing.time+' →';
      button.dataset.radiusItem='outing';button.dataset.lat=outing.lat;button.dataset.lng=outing.lng;
      button.onclick=()=>{groupDialog.close();openOuting(outing,document.getElementById('message'));};
      section.append(button);
    });
    if(!matches.length){const p=document.createElement('p');p.textContent='Aucune sortie annoncée pour le moment.';section.append(p);}
  }).observe(groupDialog,{attributes:true,attributeFilter:['open']});
})();
