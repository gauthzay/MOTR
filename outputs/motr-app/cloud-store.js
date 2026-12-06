const fs=require('node:fs');
const path=require('node:path');

const dataRoot=process.env.MOTR_DATA_DIR||path.join(__dirname,'data');
const stores=new Map();
let pool=null;
let writeQueue=Promise.resolve();
let readyPromise=Promise.resolve();

function readFile(file,fallback){try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch(_){return fallback();}}
function writeFile(file,value){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file+'.tmp',JSON.stringify(value,null,2));fs.renameSync(file+'.tmp',file);}

if(process.env.DATABASE_URL){
  try{
    const {Pool}=require('pg');
    pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:{rejectUnauthorized:false},max:3});
    readyPromise=(async()=>{
      await pool.query('CREATE TABLE IF NOT EXISTS motr_json_store (store_key TEXT PRIMARY KEY, payload JSONB NOT NULL)');
      for(const [key,file,fallback] of [['cardex-users',path.join(dataRoot,'cardex-users.json'),()=>({users:[]})],['cardex-sessions',path.join(dataRoot,'cardex-sessions.json'),()=>({})],['community',path.join(dataRoot,'motr-community.json'),()=>({posts:[],groups:[],vehicles:[],events:[],forumThreads:[]})]]){
        const result=await pool.query('SELECT payload FROM motr_json_store WHERE store_key=$1',[key]);
        if(result.rows[0]) stores.set(key,result.rows[0].payload);
        else {const initial=readFile(file,fallback);stores.set(key,initial);await pool.query('INSERT INTO motr_json_store(store_key,payload) VALUES($1,$2)',[key,initial]);}
      }
    })().catch(error=>{console.error('MOTR database initialization failed:',error.message);throw error;});
  }catch(error){console.error('MOTR database driver unavailable:',error.message);}
}

function ready(){return readyPromise;}
function read(key,file,fallback){return stores.has(key)?stores.get(key):readFile(file,fallback);}
async function readFresh(key,file,fallback){if(pool){try{await readyPromise;const result=await pool.query('SELECT payload FROM motr_json_store WHERE store_key=$1',[key]);if(result.rows[0]){stores.set(key,result.rows[0].payload);return result.rows[0].payload;}}catch(error){console.error('MOTR database refresh failed:',error.message);}}return read(key,file,fallback);}
function save(key,file,value){stores.set(key,value);if(pool){writeQueue=writeQueue.then(()=>pool.query('INSERT INTO motr_json_store(store_key,payload) VALUES($1,$2) ON CONFLICT(store_key) DO UPDATE SET payload=EXCLUDED.payload',[key,value])).catch(error=>console.error('MOTR database write failed:',error.message));return writeQueue;}writeFile(file,value);return Promise.resolve();}
module.exports={dataRoot,ready,read,readFresh,save};
