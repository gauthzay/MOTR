const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const cardexApi = require('./cardex-api');
const cloudStore = require('./cloud-store');

const root = __dirname;
const dataFolder = cloudStore.dataRoot;
const dataFile = path.join(dataFolder, 'motr-community.json');
const port = Number(process.env.PORT || 4173);
const tileCacheFolder = path.join(dataFolder, 'tiles');
const tileCacheMaxAge = 7 * 24 * 60 * 60 * 1000;
const feedbackAttempts = new Map();
const contentTypes = { '.css':'text/css; charset=utf-8', '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.json':'application/json; charset=utf-8', '.webmanifest':'application/manifest+json; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.ico':'image/x-icon' };

function blankState() { return { posts: [], groups: [], vehicles: [], events: [], forumThreads: [] }; }
function readState() { return { ...blankState(), ...cloudStore.read('community',dataFile,blankState) }; }
function writeState(state) { return cloudStore.save('community',dataFile,state); }
function json(res, status, value) { res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store' }); res.end(JSON.stringify(value)); }
function readJson(req) { return new Promise((resolve, reject) => { let raw=''; req.on('data', chunk => { raw += chunk; if (raw.length > 3_000_000) { reject(new Error('Payload trop volumineux')); req.destroy(); } }); req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch (_) { reject(new Error('JSON invalide')); } }); req.on('error', reject); }); }
function text(value, limit=180) { return typeof value === 'string' ? value.trim().slice(0, limit) : ''; }
function groupTopics(body) { if(!Array.isArray(body.topics)){const legacy=text(body.topic,40);return legacy?[legacy]:[];}return [...new Set(body.topics.map(value=>text(value,40)).filter(Boolean))].slice(0,12); }

function tileResponse(req, res, pathname) {
  const match = pathname.match(/^\/tiles\/(\d{1,2})\/(\d+)\/(\d+)\.png$/);
  if (!match) return false;
  const [, z, x, y] = match.map(Number);
  const max = 2 ** z;
  if (z > 19 || x >= max || y >= max) { res.writeHead(400); res.end('Tuile invalide'); return true; }
  const cacheFile = path.join(tileCacheFolder, `${z}-${x}-${y}.png`);
  const serve = (body) => { res.writeHead(200, { 'Content-Type':'image/png', 'Cache-Control':'public, max-age=604800' }); res.end(body); };
  fs.stat(cacheFile, (statError, stats) => {
    if (!statError && Date.now() - stats.mtimeMs < tileCacheMaxAge) return fs.readFile(cacheFile, (error, body) => error ? fetchTile() : serve(body));
    fetchTile();
  });
  function fetchTile() {
    const request = https.get(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`, {
      headers: {
        'User-Agent': 'MOTR/1.0 (local community map)',
        ...(req.headers.referer ? { Referer: req.headers.referer } : {})
      }
    }, upstream => {
      if (upstream.statusCode !== 200) { res.writeHead(upstream.statusCode || 502); upstream.resume(); res.end('Tuile indisponible'); return; }
      const chunks = []; upstream.on('data', chunk => chunks.push(chunk)); upstream.on('end', () => {
        const body = Buffer.concat(chunks);
        fs.mkdir(tileCacheFolder, { recursive:true }, () => fs.writeFile(cacheFile, body, () => {}));
        serve(body);
      });
    });
    request.setTimeout(10000, () => request.destroy(new Error('Délai dépassé')));
    request.on('error', () => { if (!res.headersSent) { res.writeHead(502); res.end('Service cartographique indisponible'); } });
  }
  return true;
}

const api = async (req, res, pathname) => {
  if (req.method === 'GET' && pathname === '/api/state') {const state=readState(),account=cardexApi.getAuthenticatedAccount(req);return json(res,200,{...state,posts:(state.posts||[]).map(({likedBy,...post})=>({...post,liked:Boolean(account&&Array.isArray(likedBy)&&likedBy.includes(account.id))}))});}
  if (req.method === 'GET' && pathname === '/api/events') {const state=await cloudStore.readFresh('community',dataFile,blankState);return json(res,200,{events:state.events||[]});}
  if (req.method === 'GET' && pathname === '/api/forum') {const state=await cloudStore.readFresh('community',dataFile,blankState);return json(res,200,{threads:state.forumThreads||[]});}
  const groupDiscussion=pathname.match(/^\/api\/groups\/([^/]+)\/messages$/);
  if(req.method==='GET'&&groupDiscussion){const account=cardexApi.getAuthenticatedAccount(req);if(!account)return json(res,401,{error:'Connecte-toi pour lire cette discussion.'});const state=await cloudStore.readFresh('community',dataFile,blankState),group=state.groups.find(candidate=>candidate.id===groupDiscussion[1]);if(!group)return json(res,404,{error:'Groupe introuvable.'});if(!(group.memberIds||[]).includes(account.id)&&group.ownerId!==account.id)return json(res,403,{error:'Rejoins ce groupe pour lire sa discussion.'});return json(res,200,{messages:(Array.isArray(group.messages)?group.messages:[]).slice(-200)});}
  if (req.method !== 'POST') return json(res, 405, { error:'Méthode non autorisée' });
  try {
    const body = await readJson(req); const account = cardexApi.getAuthenticatedAccount(req);
    if(pathname==='/api/feedback'){
      if(!account)return json(res,401,{error:'Connecte-toi pour envoyer un retour.'});
      const message=text(body.message,2500),category=text(body.category,40),allowedCategories=new Set(['Bug ou problème','Idée d’amélioration','Ergonomie / design','Autre retour']);
      if(!message)return json(res,400,{error:'Écris ton retour avant de l’envoyer.'});
      if(!allowedCategories.has(category))return json(res,400,{error:'Choisis un type de retour valide.'});
      const apiKey=process.env.RESEND_API_KEY,from=process.env.MOTR_FEEDBACK_FROM,to=process.env.MOTR_FEEDBACK_TO;
      if(!apiKey||!from||!to)return json(res,503,{error:'L’envoi des retours n’est pas encore configuré. Réessaie plus tard.'});
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from.replace(/^.*<([^>]+)>.*$/,'$1'))||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to))return json(res,503,{error:'La configuration du service mail est invalide.'});
      const now=Date.now(),recent=(feedbackAttempts.get(account.id)||[]).filter(timestamp=>timestamp>now-60*60*1000);
      if(recent.length>=3)return json(res,429,{error:'Tu as atteint la limite de retours. Réessaie dans une heure.'});
      const sent=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json'},body:JSON.stringify({from,to:[to],subject:`[MOTR bêta] ${category}`,text:`Retour envoyé depuis MOTR\nPseudo : @${account.name}\nCatégorie : ${category}\n\n${message}`}),signal:AbortSignal.timeout(12000)});
      if(!sent.ok){
        const providerError=await sent.json().catch(()=>({}));
        const providerName=text(providerError.name||providerError.code,80);
        const providerMessage=text(providerError.message,500).replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[adresse e-mail]').replace(/\bre_[A-Za-z0-9_-]+\b/g,'[clé masquée]');
        console.error(`Feedback email provider returned ${sent.status}${providerName?` ${providerName}`:''}${providerMessage?`: ${providerMessage}`:''}`);
        const sandboxRestriction=/testing emails to your own|resend\.dev|domain.*not verified|domain not verified/i.test(providerMessage);
        if(sandboxRestriction)return json(res,502,{error:'Resend refuse cet envoi avec l’expéditeur de test. Vérifie que le destinataire est l’adresse du compte Resend, ou configure un domaine d’expédition vérifié.'});
        return json(res,502,{error:'Le service mail n’a pas accepté le retour. Réessaie plus tard.'});
      }
      feedbackAttempts.set(account.id,[...recent,now]);
      return json(res,201,{ok:true});
    }
    const state = await cloudStore.readFresh('community',dataFile,blankState); let item;
    if (pathname === '/api/events') {
      if (!account) return json(res, 401, { error:'Connecte-toi pour créer une balade.' });
      const title=text(body.title,80), date=text(body.date,30), place=text(body.place,120), description=text(body.description,500), maxParticipants=Math.max(2,Math.min(200,Number(body.maxParticipants)||20));
      if (!title || !date || !place) return json(res,400,{error:'Titre, date et lieu sont requis.'});
      const kind=body.kind==='gathering'?'gathering':'ride';item={id:randomUUID(),ownerId:account.id,ownerName:account.name,title,date,place,description,kind,maxParticipants,participants:[account.name],createdAt:new Date().toISOString()};state.events.unshift(item);await writeState(state);return json(res,201,item);
    }
    const eventComments=pathname.match(/^\/api\/events\/([^/]+)\/comments$/);
    if(eventComments){if(!account)return json(res,401,{error:'Connecte-toi pour participer à la discussion.'});const event=state.events.find(candidate=>candidate.id===eventComments[1]);if(!event)return json(res,404,{error:'Évènement introuvable.'});const comment=text(body.text,1000);if(!comment)return json(res,400,{error:'Écris un message avant de l’envoyer.'});event.comments=Array.isArray(event.comments)?event.comments:[];const entry={id:randomUUID(),authorId:account.id,author:account.name,text:comment,createdAt:new Date().toISOString()};event.comments.push(entry);await writeState(state);if(event.ownerId&&event.ownerId!==account.id)await cardexApi.addNotificationToAccount(event.ownerId,{id:randomUUID(),type:'event-comment',actorId:account.id,actorName:account.name,title:'Nouveau commentaire',text:`${account.name} a répondu à « ${event.title} ».`,target:'events',targetId:event.id,createdAt:entry.createdAt,read:false});return json(res,201,event);}
    if (pathname === '/api/events/join') {
      if (!account) return json(res, 401, { error:'Connecte-toi pour participer à une balade.' });
      const eventId=text(body.eventId,80), event=state.events.find(candidate=>candidate.id===eventId);if(!event)return json(res,404,{error:'Évènement introuvable.'});event.participants=Array.isArray(event.participants)?event.participants:[];if(event.participants.includes(account.name))return json(res,200,event);if(event.participants.length>=event.maxParticipants)return json(res,409,{error:'Cet évènement est complet.'});event.participants.push(account.name);await writeState(state);return json(res,200,event);
    }
    const reaction = pathname.match(/^\/api\/posts\/([^/]+)\/(like|share|comments)$/);
    if (reaction) {
      if (!account) return json(res, 401, { error:'Connecte-toi pour interagir avec la communauté.' });
      item = state.posts.find(post => post.id === reaction[1]); if (!item) return json(res, 404, { error:'Publication introuvable' });
      item.likes = Number(item.likes || 0); item.shares = Number(item.shares || 0); item.comments = Array.isArray(item.comments) ? item.comments : [];
      if (reaction[2] === 'like') { item.likedBy=Array.isArray(item.likedBy)?item.likedBy:[];const likedIndex=item.likedBy.indexOf(account.id);if(likedIndex>=0){item.likedBy.splice(likedIndex,1);item.likes=Math.max(0,item.likes-1);}else{item.likedBy.push(account.id);item.likes+=1;} }
      if (reaction[2] === 'share') item.shares += 1;
      if (reaction[2] === 'comments') { const comment = text(body.text, 280); if (!comment) return json(res, 400, { error:'Commentaire vide' }); item.comments.push({ id:randomUUID(), author:account.name, text:comment, createdAt:new Date().toISOString() }); }
      await writeState(state);const {likedBy=[],...publicItem}=item;return json(res,200,{...publicItem,liked:likedBy.includes(account.id)});
    }
    if (pathname === '/api/posts') {
      if (!account) return json(res, 401, { error:'Connecte-toi pour publier.' });
      const bodyText = text(body.text, 700), category=text(body.category,30)||'Général', image=typeof body.image==='string'&&/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(body.image)&&body.image.length<=2_500_000?body.image:''; if (!bodyText&&!image) return json(res, 400, { error:'Ajoute un texte ou une photo pour publier.' });
      item = { id:randomUUID(), ownerId:account.id, text:bodyText, category, image, author:account.name, profilePhoto:typeof account.profilePhoto==='string'?account.profilePhoto:'', city:'', likes:0, likedBy:[], shares:0, comments:[], createdAt:new Date().toISOString() }; state.posts.unshift(item);
    } else if (pathname === '/api/forum') {
      if (!account) return json(res, 401, { error:'Connecte-toi pour lancer une discussion.' });
      const title=text(body.title,120), bodyText=text(body.text,2500), category=text(body.category,48)||'Général';if(!title||!bodyText)return json(res,400,{error:'Un titre et un message sont requis.'});
      item={id:randomUUID(),ownerId:account.id,author:account.name,title,text:bodyText,category,comments:[],createdAt:new Date().toISOString()};state.forumThreads=Array.isArray(state.forumThreads)?state.forumThreads:[];state.forumThreads.unshift(item);
    } else if ((item=pathname.match(/^\/api\/forum\/([^/]+)\/comments$/))) {
      if (!account) return json(res, 401, { error:'Connecte-toi pour répondre.' });
      const thread=state.forumThreads.find(candidate=>candidate.id===item[1]);if(!thread)return json(res,404,{error:'Discussion introuvable.'});const comment=text(body.text,1200);if(!comment)return json(res,400,{error:'Écris une réponse avant de l’envoyer.'});thread.comments=Array.isArray(thread.comments)?thread.comments:[];thread.comments.push({id:randomUUID(),ownerId:account.id,author:account.name,text:comment,createdAt:new Date().toISOString()});await writeState(state);return json(res,201,thread);
    } else if (pathname === '/api/groups') {
      if (!account) return json(res, 401, { error:'Connecte-toi pour créer un groupe.' });
      const name = text(body.name, 70), topics=groupTopics(body), description=text(body.description,500), image=typeof body.image==='string'&&/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(body.image)&&body.image.length<=2_500_000?body.image:''; if (!name) return json(res, 400, { error:'Nom du groupe requis' });
      item = { id:randomUUID(), ownerId:account.id, ownerName:account.name, memberIds:[account.id], name, topic:topics[0]||'Communauté', topics, description, image, createdAt:new Date().toISOString() }; state.groups.unshift(item);
    } else if ((item=pathname.match(/^\/api\/groups\/([^/]+)\/join$/))) {
      if (!account) return json(res,401,{error:'Connecte-toi pour rejoindre un groupe.'});
      const group=state.groups.find(candidate=>candidate.id===item[1]);if(!group)return json(res,404,{error:'Groupe introuvable.'});
      group.memberIds=Array.isArray(group.memberIds)?group.memberIds:[];if(!group.memberIds.includes(group.ownerId))group.memberIds.unshift(group.ownerId);
      if(!group.memberIds.includes(account.id))group.memberIds.push(account.id);
      await writeState(state);return json(res,200,group);
    } else if ((item=pathname.match(/^\/api\/groups\/([^/]+)\/messages$/))) {
      if(!account)return json(res,401,{error:'Connecte-toi pour participer à cette discussion.'});const group=state.groups.find(candidate=>candidate.id===item[1]);if(!group)return json(res,404,{error:'Groupe introuvable.'});group.memberIds=Array.isArray(group.memberIds)?group.memberIds:[];if(!group.memberIds.includes(account.id)&&group.ownerId!==account.id)return json(res,403,{error:'Rejoins ce groupe pour écrire dans sa discussion.'});const message=text(body.text,1000);if(!message)return json(res,400,{error:'Écris un message avant de l’envoyer.'});group.messages=Array.isArray(group.messages)?group.messages:[];const entry={id:randomUUID(),authorId:account.id,author:account.name,text:message,createdAt:new Date().toISOString()};group.messages.push(entry);if(group.messages.length>2000)group.messages=group.messages.slice(-2000);await writeState(state);return json(res,201,{messages:group.messages,entry});
    } else if ((item=pathname.match(/^\/api\/groups\/([^/]+)$/))) {
      if (!account) return json(res, 401, { error:'Connecte-toi pour modifier un groupe.' });
      const group=state.groups.find(candidate=>candidate.id===item[1]); if(!group)return json(res,404,{error:'Groupe introuvable.'});
      if(group.ownerId!==account.id)return json(res,403,{error:'Seul le créateur peut modifier ce groupe.'});
      const name=text(body.name,70),topics=groupTopics(body);if(!name)return json(res,400,{error:'Nom du groupe requis.'});
      group.name=name;group.topics=topics;group.topic=topics[0]||'Communauté';group.description=text(body.description,500);
      if(body.clearImage===true)group.image='';else if(typeof body.image==='string'&&body.image){if(!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(body.image)||body.image.length>2_500_000)return json(res,400,{error:'La photo doit être une image de moins de 2 Mo.'});group.image=body.image;}
      await writeState(state);return json(res,200,group);
    } else if (pathname === '/api/vehicles') {
      const brand=text(body.brand,50), model=text(body.model,70); if (!brand || !model) return json(res,400,{error:'Marque et modèle requis'});
      const image = typeof body.image === 'string' && body.image.length < 2_500_000 ? body.image : '';
      item = { id:randomUUID(), brand, model, power:text(body.power,20), year:text(body.year,10), fuel:text(body.fuel,25), image, createdAt:new Date().toISOString() }; state.vehicles.unshift(item);
    } else return json(res, 404, { error:'Route inconnue' });
    await writeState(state); return json(res, 201, item);
  } catch (error) { return json(res, 400, { error:error.message || 'Requête invalide' }); }
};

const host = process.env.HOST || '0.0.0.0';
const server=http.createServer(async (req,res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`); const pathname = decodeURIComponent(url.pathname);
  if (req.method === 'GET' && tileResponse(req, res, pathname)) return;
  if (await cardexApi(req,res,pathname)) return;
  if (pathname.startsWith('/api/')) return api(req,res,pathname);
  const clean = pathname === '/' ? '/index.html' : pathname;
  const allowed = new Set(['/index.html','/sync.js','/v0.js','/filters.js','/map.js','/radius.js','/cardex.js','/cardex-catalog.js','/social.js','/group-chat.js','/messenger.js','/messages.css','/cardex.css','/leaflet.js','/leaflet.css','/manifest.webmanifest','/icon.svg','/sw.js']);
  if (!allowed.has(clean) && !/^\/images\/[a-zA-Z0-9_-]+\.(png|jpg|webp)$/.test(clean)) return json(res,404,{error:'Page introuvable'});
  const file = path.resolve(root, '.' + clean);
  if (!file.startsWith(root)) return json(res,403,{error:'Accès refusé'});
  fs.readFile(file, (error, data) => { if (error) return res.end(error.code === 'ENOENT' ? 'Page introuvable' : 'Erreur serveur'); res.writeHead(200, {'Content-Type':contentTypes[path.extname(file)] || 'application/octet-stream','Cache-Control':'no-store'}); res.end(data); });
});
Promise.all([cloudStore.ready(),cardexApi.ready]).then(()=>server.listen(port,host, () => console.log(`MOTR. est prêt sur http://${host}:${port}`))).catch(error=>{console.error(error);process.exit(1);});
