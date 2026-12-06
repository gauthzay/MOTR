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

  const hasnon = [50.42395,3.38656];
  const distanceKm = point => {
    const origin=userPoint||hasnon;
    const radians = degree => degree * Math.PI / 180;
    const dLat = radians(point.lat - origin[0]), dLng = radians(point.lng - origin[1]);
    const a = Math.sin(dLat/2)**2 + Math.cos(radians(origin[0]))*Math.cos(radians(point.lat))*Math.sin(dLng/2)**2;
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
  const liveMarkers = new Map(), livePeople = new Map();
  const durationLabel=seconds=>seconds===0?'jusqu’à désactivation':seconds===1800?'30 min':seconds===3600?'1 h':'2 h';
  function updatePresenceStatus(){const expires=online&&onlineUntil?new Date(onlineUntil).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}):'';status.textContent=online?`Statut en ligne · position partagée${expires?` jusqu’à ${expires}`:' jusqu’à désactivation'}.`:'Statut hors ligne · ta position n’est pas partagée.';}
  function reflectPresence(person){online=Boolean(person);onlineUntil=person?.expiresAt?Date.parse(person.expiresAt):0;onlineButton.classList.toggle('is-online',online);onlineButton.setAttribute('aria-pressed',String(online));onlineButton.textContent=online?(onlineUntil?`● En ligne · ${new Date(onlineUntil).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})}`:'● En ligne · actif'):'● Apparaître en ligne';document.getElementById('profile-visibility').textContent=online?(onlineUntil?`En ligne · expiration à ${new Date(onlineUntil).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})}`:'En ligne · jusqu’à désactivation'):'Statut hors ligne · position non partagée';userMarker?.getElement()?.querySelector('.my-position')?.classList.toggle('is-online',online);updatePresenceStatus();}
  async function publishPresence(){const response=await fetch('/api/cardex/presence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({online,lat:userPoint?.[0],lng:userPoint?.[1],locationType:'gps',duration:Number(durationSelect?.value||1800)})});let result={};try{result=await response.json();}catch(_){}if(!response.ok)throw Error(result.error||'Le partage de position est indisponible.');return result;}
  const selectLivePerson=person=>{mapCard.hidden=false;document.getElementById('message').disabled=false;document.getElementById('map-name').textContent=person.name;document.getElementById('map-detail').textContent=`${person.locationType==='test'?'Position de test':'En ligne'} · ${person.vehicle} · ${distanceKm(person).toFixed(1).replace('.',',')} km ${userPoint?'de toi':'de Hasnon'}`;document.getElementById('message').textContent='Voir le profil';window.motrSelectExternalPerson?.(person);};
  const renderNearby=users=>{const list=document.getElementById('nearby-list'),count=document.getElementById('nearby-count');if(!list)return;list.replaceChildren();const sorted=users.slice().sort((a,b)=>distanceKm(a)-distanceKm(b));count.textContent=`${sorted.length} passionné${sorted.length>1?'s':''} en ligne · triés par distance ${userPoint?'de toi':'de Hasnon'}`;if(!sorted.length){const empty=document.createElement('p');empty.className='empty-state';empty.textContent='Aucun autre passionné en ligne pour le moment.';list.append(empty);return;}sorted.forEach(person=>{const card=document.createElement('article');card.className='person';card.dataset.liveId=person.id;card.setAttribute('role','button');card.tabIndex=0;card.setAttribute('aria-label',`Voir le profil de ${person.name}`);const photo=person.photo||'icon.svg';card.innerHTML=`<span class="car-icon"><img src="${photo}" alt=""></span><div><b></b><small></small></div>`;card.querySelector('b').textContent=person.name;card.querySelector('small').textContent=`${person.vehicle} · ${distanceKm(person).toFixed(1).replace('.',',')} km ${userPoint?'de toi':'de Hasnon'}`;const open=()=>{const marker=liveMarkers.get(person.id);if(marker)map.setView(marker.getLatLng(),13);selectLivePerson(person);};card.addEventListener('click',open);card.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();open();}});list.append(card);});};
  async function refreshPresence(){try{const response=await fetch('/api/cardex/presence/public',{cache:'no-store'});if(!response.ok)return;const data=await response.json(),users=Array.isArray(data.users)?data.users:[],seen=new Set(),myId=window.motrCurrentUserId?.();for(const person of users){seen.add(person.id);livePeople.set(person.id,person);let marker=liveMarkers.get(person.id);const photo=person.photo||'icon.svg';const icon=L.divIcon({className:'motr-marker',iconSize:[52,52],iconAnchor:[26,52],html:`<button type="button" class="vehicle v4" aria-label="Sélectionner ${person.name}" data-person="${person.name}"><img src="${photo}" alt="" aria-hidden="true"></button>`});if(!marker){marker=L.marker([person.lat,person.lng],{icon,title:person.name}).addTo(map);marker.on('click',()=>selectLivePerson(livePeople.get(person.id)||person));liveMarkers.set(person.id,marker);}marker.setLatLng([person.lat,person.lng]).setIcon(icon);if(myId&&person.id===myId)reflectPresence(person);}for(const [id,marker] of liveMarkers)if(!seen.has(id)){map.removeLayer(marker);liveMarkers.delete(id);livePeople.delete(id);if(myId&&id===myId)reflectPresence(null);}renderNearby(users.filter(person=>person.id!==myId));}catch(_){} }
  const clearSelection = () => {
    mapCard.hidden = true;
    document.getElementById('map-name').textContent = 'Aucun utilisateur sélectionné';
    document.getElementById('map-detail').textContent = 'Clique sur un véhicule ou un profil pour afficher sa fiche.';
    document.getElementById('message').disabled = true;
    document.querySelectorAll('#real-map .vehicle').forEach(button => button.classList.remove('selected'));
  };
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
    updatePresenceStatus();
    publishPresence().then(()=>refreshPresence()).catch(error=>{if(!online)return;online=false;onlineUntil=0;onlineButton.classList.remove('is-online');onlineButton.setAttribute('aria-pressed','false');onlineButton.textContent='● Apparaître en ligne';document.getElementById('profile-visibility').textContent='Statut hors ligne · position non partagée';userMarker?.getElement()?.querySelector('.my-position')?.classList.remove('is-online');status.textContent=error.message||'Impossible de partager ta position.';});
  }
  const beginPresence=duration=>{durationSelect.value=String(duration);if(userPoint)setOnline(true);else{pendingOnline=true;locate();}};
  setInterval(()=>{if(online&&onlineUntil&&Date.now()>=onlineUntil){online=false;onlineUntil=0;setOnline(false);status.textContent='Partage de position terminé · tu es hors ligne.';}},15000);
  function locate() {
    if (locating) return;
    if (!navigator.geolocation) { centerButton.dataset.locationDenied='true';centerButton.textContent='⌖ Autoriser ma position';status.textContent='La localisation n’est pas disponible dans ce navigateur.';return; }
    locating = true;
    status.textContent='Recherche de ta position…';
    navigator.geolocation.getCurrentPosition(position => {
      locating = false;
      centerButton.dataset.locationDenied='false';
      userPoint=[position.coords.latitude,position.coords.longitude];
      if (userMarker) userMarker.setLatLng(userPoint);
      else userMarker=L.marker(userPoint,{icon:L.divIcon({className:'motr-user-marker',iconSize:[18,18],iconAnchor:[9,9],html:'<div class="my-position" aria-label="Ma position"></div>'}),title:'Ma position'}).addTo(map);
      map.flyTo(userPoint,11,{duration:0.8});
      status.textContent=online?'Carte centrée · statut en ligne.':'Carte centrée sur ta position · statut hors ligne.';
      centerButton.textContent='⌖ Me recentrer';
      if (pendingOnline) { pendingOnline=false; setOnline(true); }
      else if (online) publishPresence();
    }, error => {
      locating = false;
      centerButton.dataset.locationDenied='true';
      status.textContent = error.code === 1 ? 'Localisation bloquée : autorise-la dans les réglages du site (cadenas près de l’adresse), puis touche « Autoriser ma position ».' : 'Position indisponible · vérifie le GPS ou les autorisations du navigateur puis réessaie.';
      centerButton.textContent='⌖ Autoriser ma position';
    }, { enableHighAccuracy:false, timeout:10000, maximumAge:60000 });
  }
  centerButton.addEventListener('click', () => { if (!userPoint||centerButton.dataset.locationDenied==='true') locate(); else map.flyTo(userPoint,11,{duration:0.8}); });
  onlineButton.addEventListener('click', () => {
    if (online) return setOnline(false);
    if (presenceDialog) return presenceDialog.showModal();
    beginPresence(1800);
  });
  presenceDialog?.querySelector('form')?.addEventListener('submit',event=>{event.preventDefault();if(event.submitter?.value==='cancel'){presenceDialog.close();return;}const duration=presenceDialog.querySelector('input[name="presence-duration"]:checked')?.value||'1800';presenceDialog.close();beginPresence(Number(duration));});
  presenceDialog?.querySelector('[value="cancel"]')?.addEventListener('click',()=>presenceDialog.close());
  document.querySelector('nav button[data-view="map"]').addEventListener('click',() => requestAnimationFrame(() => map.invalidateSize()));
  refreshPresence();setInterval(refreshPresence,15000);
  window.addEventListener('motr-authenticated',()=>{locate();refreshPresence();});
  if (!document.body.classList.contains('motr-locked')) locate();
})();
