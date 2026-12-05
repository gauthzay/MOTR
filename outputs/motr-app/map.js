(() => {
  const status = document.getElementById('map-status');
  const centerButton = document.getElementById('locate');
  const onlineButton = document.getElementById('online');
  const presenceDialog = document.getElementById('presence-dialog');
  const durationSelect = document.createElement('select');
  durationSelect.id = 'presence-duration';
  durationSelect.hidden = true;
  durationSelect.innerHTML = '<option value="1800">30 min</option><option value="3600">1 h</option><option value="7200">2 h</option><option value="0">Jusqu’à désactivation</option>';
  document.body.append(durationSelect);
  if (!window.L) {
    status.textContent = 'La carte ne peut pas se charger. Vérifie ta connexion Internet.';
    centerButton.disabled = true;
    onlineButton.disabled = true;
    return;
  }

  const demo = [
    { name:'Nora · Alpine A110', lat:50.4400, lng:3.4070, photo:'images/alpine-demo.png', color:'v1' },
    { name:'Max · Golf GTI', lat:50.3980, lng:3.3350, photo:'images/golf-demo.png', color:'v2' },
    { name:'Lina · Mazda MX-5', lat:50.3740, lng:3.4270, photo:'images/mazda-demo.png', color:'v3' },
    { name:'Yanis · Porsche 718', lat:50.4530, lng:3.5110, photo:'images/porsche-demo.png', color:'v4' }
  ];
  const hasnon = [50.42395,3.38656];
  const distanceKm = point => {
    const radians = degree => degree * Math.PI / 180;
    const dLat = radians(point.lat - hasnon[0]), dLng = radians(point.lng - hasnon[1]);
    const a = Math.sin(dLat/2)**2 + Math.cos(radians(hasnon[0]))*Math.cos(radians(point.lat))*Math.sin(dLng/2)**2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
  };
  const map = L.map('real-map', { zoomControl:true, scrollWheelZoom:false }).setView(hasnon,11);
  const mapCard = document.querySelector('.map-card.selected-profile');
  const colorPreference = window.matchMedia('(prefers-color-scheme: dark)');
  const updateMapTheme = () => {
    const hour = new Date().getHours();
    let forcedDark=false;try{forcedDark=localStorage.getItem('motr-pref-dark-map')==='1';}catch(_){}
    document.getElementById('real-map').classList.toggle('is-dark', forcedDark || colorPreference.matches || hour >= 19 || hour < 7);
  };
  updateMapTheme();
  colorPreference.addEventListener?.('change', updateMapTheme);
  window.addEventListener('motr-map-theme',updateMapTheme);
  setInterval(updateMapTheme, 60_000);
  L.tileLayer('/tiles/{z}/{x}/{y}.png', {
    maxZoom:19,
    attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  let userMarker = null, userPoint = null, online = false, locating = false, pendingOnline = false, onlineUntil = 0;
  const markers = new Map(), liveMarkers = new Map();
  const durationLabel=seconds=>seconds===0?'jusqu’à désactivation':seconds===1800?'30 min':seconds===3600?'1 h':'2 h';
  async function publishPresence(){const response=await fetch('/api/cardex/presence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({online,lat:userPoint?.[0],lng:userPoint?.[1],duration:Number(durationSelect?.value||1800)})});let result={};try{result=await response.json();}catch(_){}if(!response.ok)throw Error(result.error||'Le partage de position est indisponible.');return result;}
  async function refreshPresence(){try{const response=await fetch('/api/cardex/presence/public');if(!response.ok)return;const data=await response.json(),seen=new Set();for(const person of data.users||[]){seen.add(person.id);let marker=liveMarkers.get(person.id);const photo=person.photo||'images/alpine-demo.png';const icon=L.divIcon({className:'motr-marker',iconSize:[52,52],iconAnchor:[26,52],html:`<button type="button" class="vehicle v4" aria-label="Sélectionner ${person.name}" data-person="${person.name}"><img src="${photo}" alt="" aria-hidden="true"></button>`});if(!marker){marker=L.marker([person.lat,person.lng],{icon,title:person.name}).addTo(map);marker.on('click',()=>{mapCard.hidden=false;document.getElementById('message').disabled=false;document.getElementById('map-name').textContent=person.name;document.getElementById('map-detail').textContent=`En ligne · ${person.vehicle} · ${distanceKm(person).toFixed(1).replace('.',',')} km de Hasnon`;document.getElementById('message').textContent='Voir le profil';window.motrSelectExternalPerson?.(person);});liveMarkers.set(person.id,marker);}marker.setLatLng([person.lat,person.lng]).setIcon(icon);}for(const [id,marker] of liveMarkers)if(!seen.has(id)){map.removeLayer(marker);liveMarkers.delete(id);}}catch(_){} }
  const clearSelection = () => {
    mapCard.hidden = true;
    document.getElementById('map-name').textContent = 'Aucun utilisateur sélectionné';
    document.getElementById('map-detail').textContent = 'Clique sur un véhicule ou un profil pour afficher sa fiche.';
    document.getElementById('message').disabled = true;
    document.querySelectorAll('#real-map .vehicle').forEach(button => button.classList.remove('selected'));
  };
  const select = name => {
    mapCard.hidden = false;
    document.getElementById('message').disabled = false;
    document.getElementById('map-name').textContent = name;
    const person = demo.find(item => item.name === name);
    document.getElementById('map-detail').textContent = person ? `Profil de démonstration · ${distanceKm(person).toFixed(1).replace('.',',')} km de Hasnon` : 'Profil de démonstration · près de Hasnon';
    document.querySelectorAll('#real-map .vehicle').forEach(button => button.classList.toggle('selected', button.dataset.person === name));
    window.motrSelectPerson?.(name);
  };
  demo.forEach(person => {
    const icon = L.divIcon({ className:'motr-marker', iconSize:[52,52], iconAnchor:[26,52], html:`<button type="button" class="vehicle ${person.color}" aria-label="Sélectionner ${person.name}" data-person="${person.name}"><img src="${person.photo}" alt="" aria-hidden="true"></button>` });
    const marker = L.marker([person.lat,person.lng],{icon,title:person.name}).addTo(map);
    marker.on('click',() => select(person.name));
    markers.set(person.name,marker);
    const card = [...document.querySelectorAll('.nearby .person[data-person]')].find(item => item.dataset.person === person.name);
    if (card) card.querySelector('small').textContent = `${person.name.split(' · ')[1]} · ${distanceKm(person).toFixed(1).replace('.',',')} km de Hasnon`;
  });
  clearSelection();
  map.on('click',event=>{if(!event.originalEvent?.target?.closest('.leaflet-marker-icon'))clearSelection();});

  function setOnline(value) {
    online = value;
    const duration=Number(durationSelect?.value||1800); onlineUntil=online&&duration?Date.now()+duration*1000:0;
    onlineButton.classList.toggle('is-online', online);
    onlineButton.setAttribute('aria-pressed', String(online));
    onlineButton.textContent = online ? `● En ligne · ${durationLabel(duration)}` : '● Apparaître en ligne';
    document.getElementById('profile-visibility').textContent = online ? `En ligne · visible ${durationLabel(duration)}` : 'Statut hors ligne · position non partagée';
    userMarker?.getElement()?.querySelector('.my-position')?.classList.toggle('is-online', online);
    status.textContent = online ? 'Tu apparais en ligne · ta position est visible pour la communauté.' : 'Statut hors ligne · ta position n’est pas publiée.';
    publishPresence().catch(error=>{if(!online)return;online=false;onlineUntil=0;onlineButton.classList.remove('is-online');onlineButton.setAttribute('aria-pressed','false');onlineButton.textContent='● Apparaître en ligne';document.getElementById('profile-visibility').textContent='Statut hors ligne · position non partagée';userMarker?.getElement()?.querySelector('.my-position')?.classList.remove('is-online');status.textContent=error.message||'Impossible de partager ta position.';});
  }
  const beginPresence=duration=>{durationSelect.value=String(duration);if(userPoint)setOnline(true);else{pendingOnline=true;locate();}};
  setInterval(()=>{if(online&&onlineUntil&&Date.now()>=onlineUntil){online=false;onlineUntil=0;setOnline(false);status.textContent='Partage de position terminé · tu es hors ligne.';}},15000);
  window.addEventListener('motr-preference-online',event=>setOnline(Boolean(event.detail)));
  function locate() {
    if (locating) return;
    if (!navigator.geolocation) { status.textContent='Position indisponible sur ce navigateur · carte centrée sur Hasnon.'; return; }
    locating = true;
    status.textContent='Recherche de ta position…';
    navigator.geolocation.getCurrentPosition(position => {
      locating = false;
      userPoint=[position.coords.latitude,position.coords.longitude];
      if (userMarker) userMarker.setLatLng(userPoint);
      else userMarker=L.marker(userPoint,{icon:L.divIcon({className:'motr-user-marker',iconSize:[18,18],iconAnchor:[9,9],html:'<div class="my-position" aria-label="Ma position"></div>'}),title:'Ma position'}).addTo(map);
      map.flyTo(userPoint,11,{duration:0.8});
      status.textContent='Carte centrée sur ta position · statut hors ligne.';
      centerButton.textContent='⌖ Me recentrer';
      if (pendingOnline) { pendingOnline=false; setOnline(true); }
      else if (online) publishPresence();
    }, error => {
      locating = false; pendingOnline = false;
      status.textContent = error.code === 1 ? 'Position refusée · autorise la localisation dans les réglages du site puis réessaie.' : 'Position indisponible · vérifie le GPS puis réessaie.';
      centerButton.textContent='⌖ Autoriser ma position';
    }, { enableHighAccuracy:false, timeout:10000, maximumAge:60000 });
  }
  centerButton.addEventListener('click', () => { if (userPoint) map.flyTo(userPoint,11,{duration:0.8}); else locate(); });
  onlineButton.addEventListener('click', () => {
    if (online) return setOnline(false);
    if (presenceDialog) return presenceDialog.showModal();
    beginPresence(1800);
  });
  presenceDialog?.querySelector('form')?.addEventListener('submit',event=>{event.preventDefault();if(event.submitter?.value==='cancel'){presenceDialog.close();return;}const duration=presenceDialog.querySelector('input[name="presence-duration"]:checked')?.value||'1800';presenceDialog.close();beginPresence(Number(duration));});
  presenceDialog?.querySelector('[value="cancel"]')?.addEventListener('click',()=>presenceDialog.close());
  document.querySelector('nav button[data-view="map"]').addEventListener('click',() => requestAnimationFrame(() => map.invalidateSize()));
  document.querySelectorAll('.nearby .person[data-person]').forEach(card => card.addEventListener('click',() => {
    const marker=markers.get(card.dataset.person);
    if (marker) { map.setView(marker.getLatLng(),13); select(card.dataset.person); }
  }));
  refreshPresence();setInterval(refreshPresence,60000);
  window.addEventListener('motr-authenticated',locate,{once:true});
  if (!document.body.classList.contains('motr-locked')) locate();
})();
