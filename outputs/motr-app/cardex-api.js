const path=require('node:path');
const crypto=require('node:crypto');
const {promisify}=require('node:util');
const cloudStore=require('./cloud-store');
const scrypt=promisify(crypto.scrypt);
const dataRoot=cloudStore.dataRoot;
const file=path.join(dataRoot,'cardex-users.json'),sessionFile=path.join(dataRoot,'cardex-sessions.json');
function readSessions(){try{const raw=cloudStore.read('cardex-sessions',sessionFile,()=>({}));return new Map(Object.entries(raw||{}).filter(([,value])=>value&&value.expiry>Date.now()));}catch(_){return new Map();}}
function saveSessions(){const raw=Object.fromEntries([...sessions].filter(([,value])=>value&&value.expiry>Date.now()));return cloudStore.save('cardex-sessions',sessionFile,raw);}
let sessions=readSessions();const attempts=new Map();
const sessionsReady=cloudStore.ready().then(()=>{sessions=readSessions();});
function read(){return cloudStore.read('cardex-users',file,()=>({users:[]}));}
function readFresh(){return cloudStore.readFresh('cardex-users',file,()=>({users:[]}));}
function save(db){return cloudStore.save('cardex-users',file,db);}
function json(res,status,data,cookie){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...(cookie?{'Set-Cookie':cookie}:{})});res.end(JSON.stringify(data));}
async function body(req){let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>9000000)throw Error('Données trop volumineuses.');}return JSON.parse(raw||'{}');}
function clean(v,max=90){return typeof v==='string'?v.trim().slice(0,max):'';}
function publicUser(u){return {id:u.id,name:u.name,models:u.models,captures:u.captures,profilePhoto:typeof u.profilePhoto==='string'?u.profilePhoto:'',interests:Array.isArray(u.interests)?u.interests:[]};}
function accountUser(u){return {...publicUser(u),email:u.email,firstName:u.firstName,lastName:u.lastName,birthDate:u.birthDate,garage:Array.isArray(u.garage)?u.garage:[],friends:Array.isArray(u.friends)?u.friends:[],following:Array.isArray(u.following)?u.following:(Array.isArray(u.friends)?u.friends:[]),rideInvitations:Array.isArray(u.rideInvitations)?u.rideInvitations:[],notifications:Array.isArray(u.notifications)?u.notifications:[]};}
function validBirthDate(value){if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const date=new Date(`${value}T00:00:00Z`);if(Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==value)return false;const today=new Date();let age=today.getUTCFullYear()-date.getUTCFullYear();const beforeBirthday=today.getUTCMonth()<date.getUTCMonth()||(today.getUTCMonth()===date.getUTCMonth()&&today.getUTCDate()<date.getUTCDate());if(beforeBirthday)age--;return age>=13&&age<=100;}
module.exports=async(req,res,pathname)=>{
  if(!pathname.startsWith('/api/cardex/'))return false;
  try{
    if(req.method!=='GET' && req.headers.origin && req.headers.origin!==`http://${req.headers.host}` && req.headers.origin!==`https://${req.headers.host}`){json(res,403,{error:'Origine non autorisée.'});return true;}
    const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('motr_session='))?.slice(13);
    const session=sessions.get(token);const db=read();const user=session&&session.expiry>Date.now()?db.users.find(u=>u.id===session.id):null;
    if(pathname==='/api/cardex/me'&&req.method==='GET'){json(res,200,{user:user?accountUser(user):null});return true;}
    const publicProfileMatch=pathname.match(/^\/api\/cardex\/profile\/([^/]+)$/);
    if(publicProfileMatch&&req.method==='GET'){
      if(!user){json(res,401,{error:'Connecte-toi pour consulter ce profil.'});return true;}
      const target=(await readFresh()).users.find(account=>account.id===decodeURIComponent(publicProfileMatch[1]));
      if(!target){json(res,404,{error:'Ce profil n’existe plus.'});return true;}
      const garage=(Array.isArray(target.garage)?target.garage:[]).filter(car=>car.visible!==false).slice(0,20).map(car=>({brand:clean(car.brand,50),model:clean(car.model,70),power:clean(car.power,20),year:clean(car.year,10),fuel:clean(car.fuel,25),images:(Array.isArray(car.images)?car.images:(car.image?[car.image]:[])).filter(image=>typeof image==='string').slice(0,5)}));
      json(res,200,{profile:{id:target.id,name:target.name,profilePhoto:typeof target.profilePhoto==='string'?target.profilePhoto:'',interests:Array.isArray(target.interests)?target.interests:[],garage}});return true;
    }
    if(pathname==='/api/cardex/presence/public'&&req.method==='GET'){
      const fresh=await readFresh(),now=Date.now();
      const users=fresh.users.filter(account=>{
        const presence=account.presence;if(!presence?.online)return false;
        if(Object.prototype.hasOwnProperty.call(presence,'expiresAt'))return presence.expiresAt===null||Date.parse(presence.expiresAt)>now;
        return Date.parse(presence.updatedAt)>now-15*60*1000;
      }).map(account=>{
        const first=Array.isArray(account.garage)?account.garage.find(car=>car.visible!==false):null;
        const images=Array.isArray(first?.images)?first.images:(first?.image?[first.image]:[]);
        const profilePhoto=typeof account.profilePhoto==='string'?account.profilePhoto:'';
        return {id:account.id,name:account.name,lat:account.presence.lat,lng:account.presence.lng,locationType:account.presence.locationType==='test'?'test':'gps',vehicle:first?.brand&&first?.model?`${clean(first.brand,50)} ${clean(first.model,70)}`:'Passionné MOTR',profilePhoto,photo:images[0]||profilePhoto,interests:Array.isArray(account.interests)?account.interests:[],expiresAt:account.presence.expiresAt??null};
      });
      json(res,200,{users});return true;
    }    if(pathname==='/api/cardex/logout'&&req.method==='POST'){sessions.delete(token);await saveSessions();json(res,200,{ok:true},'motr_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return true;}
    if(req.method!=='POST'&&!(req.method==='GET'&&(pathname==='/api/cardex/garage'||pathname==='/api/cardex/friends'||pathname==='/api/cardex/following'||pathname==='/api/cardex/notifications'||pathname==='/api/cardex/presence/public'||pathname==='/api/cardex/messages'||pathname==='/api/cardex/users/search'||/^\/api\/cardex\/messages\/[^/]+$/.test(pathname)||pathname.startsWith('/api/cardex/profile/')))){json(res,405,{error:'Méthode non autorisée.'});return true;}
    if(pathname==='/api/cardex/register'||pathname==='/api/cardex/login'){
      const key=req.socket.remoteAddress, now=Date.now();const previous=(attempts.get(key)||[]).filter(t=>t>now-60000);
      if(previous.length>=12){json(res,429,{error:'Trop de tentatives. Réessaie dans une minute.'});return true;}attempts.set(key,[...previous,now]);
      const input=await body(req), isRegister=pathname.endsWith('/register'), name=clean(input.name,32), email=clean(input.email,254).toLocaleLowerCase(), firstName=clean(input.firstName,60), lastName=clean(input.lastName,60), birthDate=clean(input.birthDate,10), password=input.password;
      if(typeof password!=='string'||password.length<10||password.length>128){json(res,400,{error:'Mot de passe : 10 à 128 caractères.'});return true;}
      if(isRegister&&!/^[\p{L}\p{N}_ -]{3,32}$/u.test(name)){json(res,400,{error:'Pseudo : 3 à 32 caractères.'});return true;}
      if(!isRegister&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){json(res,400,{error:'Email et mot de passe requis pour se connecter.'});return true;}
      let account=read().users.find(u=>isRegister?(u.name.toLocaleLowerCase()===name.toLocaleLowerCase()||u.email?.toLocaleLowerCase()===email):u.email?.toLocaleLowerCase()===email);
      if(isRegister){
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!firstName||!lastName||!validBirthDate(birthDate)){json(res,400,{error:'Renseigne un email valide, tes prénom et nom, et une date de naissance valide (13 ans minimum).'});return true;}
        if(account){json(res,409,{error:'Ce pseudo est déjà utilisé.'});return true;}
        const salt=crypto.randomBytes(16).toString('hex'),hash=(await scrypt(password,salt,64)).toString('hex');
        const latest=read();if(latest.users.some(u=>u.name.toLocaleLowerCase()===name.toLocaleLowerCase()||u.email?.toLocaleLowerCase()===email)){json(res,409,{error:'Ce pseudo ou cet email est déjà utilisé.'});return true;}
        account={id:crypto.randomUUID(),name,email,firstName,lastName,birthDate,salt,hash,models:[],captures:{},garage:[],friends:[],following:[],rideInvitations:[],notifications:[],profilePhoto:'',interests:[]};latest.users.push(account);save(latest);
      }else{
        if(!account){json(res,401,{error:'Pseudo ou mot de passe incorrect.'});return true;}
        const hash=await scrypt(password,account.salt,64);
        if(!crypto.timingSafeEqual(Buffer.from(account.hash,'hex'),hash)){json(res,401,{error:'Pseudo ou mot de passe incorrect.'});return true;}
      }
      const keyToken=crypto.randomBytes(32).toString('hex');sessions.set(keyToken,{id:account.id,expiry:Date.now()+2592000000});await saveSessions();json(res,200,{user:accountUser(account)},`motr_session=${keyToken}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`);return true;
    }
    if(!user){json(res,401,{error:'Connecte-toi pour enregistrer ton CarDex.'});return true;}
    const input=await body(req);
    // Reload after awaiting the request body so concurrent users cannot overwrite each other.
    const latest=await readFresh(), owner=latest.users.find(u=>u.id===user.id);
    if(pathname==='/api/cardex/users/search'&&req.method==='GET'){
      const query=(new URL(req.url,'http://motr.local').searchParams.get('q')||'').trim().toLocaleLowerCase();
      if(query.length<2){json(res,200,{users:[]});return true;}
      const users=latest.users.filter(candidate=>candidate.id!==owner.id&&((candidate.name||'').toLocaleLowerCase().includes(query)||(Array.isArray(candidate.interests)&&candidate.interests.some(interest=>interest.toLocaleLowerCase().includes(query))))).slice(0,20).map(candidate=>({id:candidate.id,name:candidate.name,profilePhoto:typeof candidate.profilePhoto==='string'?candidate.profilePhoto:'',interests:Array.isArray(candidate.interests)?candidate.interests:[]}));
      json(res,200,{users});return true;
    }
    if(pathname==='/api/cardex/notifications'&&req.method==='GET'){json(res,200,{notifications:(Array.isArray(owner?.notifications)?owner.notifications:[]).slice(0,100)});return true;}
    if(pathname==='/api/cardex/notifications/read'){
      const id=clean(input.id,100),items=Array.isArray(owner.notifications)?owner.notifications:[];if(id==='all')items.forEach(item=>item.read=true);else{const item=items.find(entry=>entry.id===id);if(item)item.read=true;}owner.notifications=items;await save(latest);json(res,200,{notifications:items});return true;
    }
    const messageRoute=pathname.match(/^\/api\/cardex\/messages(?:\/([^/]+))?$/);
    if(messageRoute&&req.method==='GET'){
      owner.messages=Array.isArray(owner.messages)?owner.messages:[];
      if(!messageRoute[1]){const threads=new Map();for(const message of owner.messages){const peerId=message.fromId===owner.id?message.toId:message.fromId;const peer=latest.users.find(candidate=>candidate.id===peerId);if(!peer)continue;const current=threads.get(peerId);if(!current||Date.parse(message.createdAt)>Date.parse(current.lastMessage.createdAt))threads.set(peerId,{peer:{id:peer.id,name:peer.name,profilePhoto:peer.profilePhoto||''},lastMessage:{id:message.id,fromId:message.fromId,text:message.text,attachment:message.attachment?{type:message.attachment.type}:null,createdAt:message.createdAt},unread:0});if(message.toId===owner.id&&!message.readAt){const row=threads.get(peerId);if(row)row.unread++;}}json(res,200,{threads:[...threads.values()].sort((a,b)=>Date.parse(b.lastMessage.createdAt)-Date.parse(a.lastMessage.createdAt))});return true;}
      const peerId=decodeURIComponent(messageRoute[1]),peer=latest.users.find(candidate=>candidate.id===peerId);if(!peer||peer.id===owner.id){json(res,404,{error:'Conversation introuvable.'});return true;}const now=new Date().toISOString(),thread=owner.messages.filter(message=>(message.fromId===owner.id&&message.toId===peerId)||(message.fromId===peerId&&message.toId===owner.id)).sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)).slice(-200);let changed=false;thread.forEach(message=>{if(message.toId===owner.id&&!message.readAt){message.readAt=now;changed=true;}});if(changed)await save(latest);json(res,200,{peer:{id:peer.id,name:peer.name,profilePhoto:peer.profilePhoto||''},messages:thread});return true;
    }
    if(pathname==='/api/cardex/messages'&&req.method==='POST'){
      const peerId=clean(input.peerId,80),peer=latest.users.find(candidate=>candidate.id===peerId),text=clean(input.text,2000);if(!peer)return json(res,404,{error:'Cet utilisateur n’existe plus.'});if(peer.id===owner.id)return json(res,400,{error:'Tu ne peux pas t’envoyer un message.'});
      let attachment=null;if(input.attachment!==undefined&&input.attachment!==null){const value=input.attachment;if(!value||typeof value.data!=='string'||value.data.length>2_600_000)return json(res,400,{error:'Pièce jointe invalide ou trop volumineuse.'});const mime=value.data.slice(5,value.data.indexOf(';'));if(!/^image\/(jpeg|png|webp)$/.test(mime)&&!/^audio\/(webm|mp4|ogg|mpeg|wav)$/.test(mime))return json(res,400,{error:'Formats acceptés : photo JPG/PNG/WebP ou vocal WebM/M4A/OGG.'});if(!value.data.startsWith(`data:${mime};base64,`))return json(res,400,{error:'Pièce jointe illisible.'});attachment={type:mime.startsWith('image/')?'image':'audio',mime,data:value.data.slice(0,2_600_000),name:clean(value.name,100)};}
      if(!text&&!attachment)return json(res,400,{error:'Écris un message ou ajoute une pièce jointe.'});const now=new Date().toISOString(),message={id:crypto.randomUUID(),fromId:owner.id,toId:peer.id,text,attachment,createdAt:now,readAt:null};owner.messages=Array.isArray(owner.messages)?owner.messages:[];peer.messages=Array.isArray(peer.messages)?peer.messages:[];owner.messages.push(message);peer.messages.push(message);if(owner.messages.length>5000)owner.messages=owner.messages.slice(-5000);if(peer.messages.length>5000)peer.messages=peer.messages.slice(-5000);const notifications=Array.isArray(peer.notifications)?peer.notifications:[];notifications.unshift({id:crypto.randomUUID(),type:'message',actorId:owner.id,actorName:owner.name,title:'Nouveau message',text:attachment?.type==='audio'?'T’a envoyé un message vocal.':attachment?.type==='image'?'T’a envoyé une photo.':`${owner.name} t’a envoyé un message.`,target:'messages',targetId:owner.id,createdAt:now,read:false});peer.notifications=notifications.slice(0,100);await save(latest);json(res,201,{message});return true;
    }
    if(pathname==='/api/cardex/garage'&&req.method==='GET'){json(res,200,{garage:Array.isArray(owner.garage)?owner.garage:[]});return true;}
    if(pathname==='/api/cardex/garage/visibility'){
      const id=clean(input.id,80),vehicle=(Array.isArray(owner.garage)?owner.garage:[]).find(item=>item.id===id);
      if(!vehicle)return json(res,404,{error:'Véhicule introuvable.'});if(typeof input.visible!=='boolean')return json(res,400,{error:'Choisis la visibilité du véhicule.'});
      vehicle.visible=input.visible;await save(latest);json(res,200,{garage:owner.garage});return true;
    }
    if(pathname==='/api/cardex/presence'){
      const online=input.online===true,lat=Number(input.lat),lng=Number(input.lng),duration=input.duration===undefined?1800:Number(input.duration);if(online&&(!Number.isFinite(lat)||!Number.isFinite(lng)||lat<-90||lat>90||lng<-180||lng>180)){json(res,400,{error:'Position invalide.'});return true;}if(online&&!(duration===0||duration===1800||duration===3600||duration===7200)){json(res,400,{error:'Durée de visibilité invalide.'});return true;}const now=new Date();owner.presence=online?{online:true,lat,lng,locationType:input.locationType==='test'?'test':'gps',updatedAt:now.toISOString(),expiresAt:duration===0?null:new Date(now.getTime()+duration*1000).toISOString()}:{online:false,updatedAt:now.toISOString(),expiresAt:now.toISOString()};await save(latest);json(res,200,{online:owner.presence.online,expiresAt:owner.presence.expiresAt});return true;
    }
    if(pathname==='/api/cardex/garage'){
      const brand=clean(input.brand,50), model=clean(input.model,70), images=Array.isArray(input.images)?input.images.filter(image=>typeof image==='string'&&/^data:image\/jpeg;base64,/.test(image)&&image.length<1800000).slice(0,5):(typeof input.image==='string'?[input.image] : []);
      if(!brand||!model){json(res,400,{error:'Marque et modèle requis.'});return true;}
      const garage=Array.isArray(owner.garage)?owner.garage:[];const item={id:crypto.randomUUID(),brand,model,power:clean(input.power,20),year:clean(input.year,10),fuel:clean(input.fuel,25),images,visible:true,createdAt:new Date().toISOString()};garage.unshift(item);owner.garage=garage;save(latest);json(res,201,{item,garage});return true;
    }
    if(pathname==='/api/cardex/garage/update'){
      const id=clean(input.id,80),garage=Array.isArray(owner.garage)?owner.garage:[],item=garage.find(vehicle=>vehicle.id===id);if(!item)return json(res,404,{error:'Véhicule introuvable.'});const brand=clean(input.brand,50),model=clean(input.model,70);if(!brand||!model)return json(res,400,{error:'Marque et modèle requis.'});const images=Array.isArray(input.images)?input.images.filter(image=>typeof image==='string'&&/^data:image\/jpeg;base64,/.test(image)&&image.length<1800000).slice(0,5):(Array.isArray(item.images)?item.images:(item.image?[item.image]:[]));Object.assign(item,{brand,model,power:clean(input.power,20),year:clean(input.year,10),fuel:clean(input.fuel,25),images});owner.garage=garage;save(latest);json(res,200,{item,garage});return true;
    }
    if(pathname==='/api/cardex/friends'&&req.method==='GET'){json(res,200,{friends:Array.isArray(owner.friends)?owner.friends:[]});return true;}
    if(pathname==='/api/cardex/friends'){
      const name=clean(input.name,60);if(!name){json(res,400,{error:'Profil ami requis.'});return true;}const target=latest.users.find(candidate=>candidate.name?.toLocaleLowerCase()===name.toLocaleLowerCase());if(target&&target.id===owner.id){json(res,400,{error:'Tu ne peux pas t’ajouter toi-même en ami.'});return true;}const friends=Array.isArray(owner.friends)?owner.friends:[];if(!friends.some(friend=>friend.name===name)){friends.push({id:crypto.randomUUID(),name,createdAt:new Date().toISOString()});owner.friends=friends;save(latest);}json(res,201,{friends});return true;
    }
    if(pathname==='/api/cardex/friends/remove'){
      const name=clean(input.name,60);if(!name){json(res,400,{error:'Profil ami requis.'});return true;}const friends=Array.isArray(owner.friends)?owner.friends:[];owner.friends=friends.filter(friend=>friend.name!==name);save(latest);json(res,200,{friends:owner.friends});return true;
    }
    if(pathname==='/api/cardex/following'&&req.method==='GET'){json(res,200,{following:Array.isArray(owner.following)?owner.following:[]});return true;}
    if(pathname==='/api/cardex/follow'||pathname==='/api/cardex/unfollow'){
      const name=clean(input.name,60);if(!name){json(res,400,{error:'Profil requis.'});return true;}const target=latest.users.find(candidate=>candidate.name?.toLocaleLowerCase()===name.toLocaleLowerCase());if(!target){json(res,404,{error:'Cet utilisateur n’existe plus.'});return true;}if(target.id===owner.id){json(res,400,{error:'Tu ne peux pas te suivre toi-même.'});return true;}const following=Array.isArray(owner.following)?owner.following:[];const exists=following.some(item=>item.id===target.id||item.name===target.name);if(pathname.endsWith('/follow')&&!exists){following.push({id:target.id,name:target.name,createdAt:new Date().toISOString()});const notifications=Array.isArray(target.notifications)?target.notifications:[];notifications.unshift({id:crypto.randomUUID(),type:'follow',actorId:owner.id,actorName:owner.name,title:'Nouvel abonné',text:`${owner.name} a commencé à te suivre.`,target:'account',createdAt:new Date().toISOString(),read:false});target.notifications=notifications.slice(0,100);}if(pathname.endsWith('/unfollow'))owner.following=following.filter(item=>item.id!==target.id&&item.name!==target.name);else owner.following=following;await save(latest);json(res,200,{following:owner.following});return true;
    }
    if(pathname==='/api/cardex/rides'){
      const targetName=clean(input.targetName,60), eventId=clean(input.eventId,80), eventTitle=clean(input.eventTitle,80), date=clean(input.date,30), message=clean(input.message,280);if(!targetName||!eventId||!eventTitle){json(res,400,{error:'Profil et évènement de balade requis.'});return true;}const target=latest.users.find(candidate=>candidate.name?.toLocaleLowerCase()===targetName.toLocaleLowerCase());if(!target){json(res,404,{error:'Cet utilisateur n’existe plus.'});return true;}if(target.id===owner.id){json(res,400,{error:'Tu ne peux pas t’envoyer une proposition de balade.'});return true;}const rides=Array.isArray(owner.rideInvitations)?owner.rideInvitations:[];const invitation={id:crypto.randomUUID(),targetId:target.id,targetName:target.name,eventId,eventTitle,date,message,createdAt:new Date().toISOString(),status:'envoyée'};rides.unshift(invitation);owner.rideInvitations=rides;const notifications=Array.isArray(target.notifications)?target.notifications:[];notifications.unshift({id:crypto.randomUUID(),type:'ride',actorId:owner.id,actorName:owner.name,title:'Proposition de balade',text:`${owner.name} t’invite à « ${eventTitle} »${date?` · ${date}`:''}${message?` — ${message}`:''}`,target:'events',targetId:eventId,createdAt:new Date().toISOString(),read:false});target.notifications=notifications.slice(0,100);await save(latest);json(res,201,{invitation,rideInvitations:rides});return true;
    }
    if(pathname==='/api/cardex/account'){
      const email=clean(input.email,254).toLocaleLowerCase(), firstName=clean(input.firstName,60), lastName=clean(input.lastName,60), birthDate=clean(input.birthDate,10), profilePhoto=typeof input.profilePhoto==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(input.profilePhoto)&&input.profilePhoto.length<2000000?input.profilePhoto:'', interests=Array.isArray(input.interests)?[...new Set(input.interests.filter(value=>typeof value==='string').map(value=>clean(value,32)).filter(Boolean))].slice(0,8):[];
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!firstName||!lastName||!validBirthDate(birthDate)){json(res,400,{error:'Informations de compte invalides.'});return true;}
      if(latest.users.some(u=>u.id!==owner.id&&u.email?.toLocaleLowerCase()===email)){json(res,409,{error:'Cet email est déjà utilisé.'});return true;}
      if(input.newPassword!==undefined){if(typeof input.currentPassword!=='string'||input.currentPassword.length<10||typeof input.newPassword!=='string'||input.newPassword.length<10||input.newPassword.length>128){json(res,400,{error:'Pour changer ton mot de passe, indique les deux mots de passe (10 caractères minimum).'});return true;}const currentHash=await scrypt(input.currentPassword,owner.salt,64);if(!crypto.timingSafeEqual(Buffer.from(owner.hash,'hex'),currentHash)){json(res,401,{error:'Mot de passe actuel incorrect.'});return true;}owner.salt=crypto.randomBytes(16).toString('hex');owner.hash=(await scrypt(input.newPassword,owner.salt,64)).toString('hex');}
      owner.email=email;owner.firstName=firstName;owner.lastName=lastName;owner.birthDate=birthDate;if(input.profilePhoto!==undefined)owner.profilePhoto=profilePhoto;if(input.interests!==undefined)owner.interests=interests;save(latest);json(res,200,{user:accountUser(owner)});return true;
    }
    if(pathname==='/api/cardex/models'){
      const brand=clean(input.brand,50), model=clean(input.model,70);if(!brand||!model){json(res,400,{error:'Marque et modèle requis.'});return true;}
      const id='custom-'+crypto.createHash('sha256').update((brand+'|'+model).toLowerCase()).digest('hex').slice(0,20);
      if(!owner.models.some(m=>m.id===id))owner.models.push({id,brand,model});save(latest);json(res,200,{user:accountUser(owner)});return true;
    }
    if(pathname==='/api/cardex/captures'){
      const id=clean(input.id,100), brand=clean(input.brand,50), model=clean(input.model,70),photo=input.photo;
      if(!/^[a-z0-9-]+$/.test(id)||!brand||!model||typeof photo!=='string'||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo)||photo.length>2000000){json(res,400,{error:'Photo JPEG et modèle valides requis.'});return true;}
      if(owner.captures[id]){json(res,409,{error:'Ce modèle est déjà dans ton CarDex.'});return true;}
      owner.captures[id]={id,brand,model,photo,createdAt:new Date().toISOString(),verified:false};save(latest);json(res,201,{user:accountUser(owner)});return true;
    }
    json(res,404,{error:'Action inconnue.'});return true;
  }catch(error){json(res,400,{error:error.message||'Enregistrement impossible.'});return true;}
};
module.exports.getAuthenticatedAccount=req=>{const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('motr_session='))?.slice(13);const session=sessions.get(token);if(!session||session.expiry<=Date.now())return null;return read().users.find(u=>u.id===session.id)||null;};
module.exports.addNotificationToAccount=async(id,item)=>{const latest=await readFresh(),target=latest.users.find(account=>account.id===id);if(!target)return false;target.notifications=Array.isArray(target.notifications)?target.notifications:[];target.notifications.unshift(item);target.notifications=target.notifications.slice(0,100);await save(latest);return true;};
module.exports.ready=sessionsReady;
