'use client';
import {useEffect,useState,useRef} from 'react';
import {createAuthClient} from '@neon/auth/next';

export default function AuthFlow({mode,issuer}){
 const auth=useRef(null),[client,setClient]=useState(null),[query,setQuery]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[ready,setReady]=useState(false);
 useEffect(()=>{
  if(!issuer){setError('Authentication is not configured.');return}
  const a=createAuthClient();auth.current=a;
  let p=new URLSearchParams(window.location.search);
  if(mode==='login'&&window.location.pathname==='/oauth-return'&&!p.has('client_id')&&!p.has('error')){const saved=sessionStorage.getItem('foodlog-oauth-query');if(saved){window.history.replaceState(null,'',window.location.pathname+saved);p=new URLSearchParams(window.location.search)}}
  setQuery({scope:p.get('scope'),resource:p.get('resource'),redirect:p.get('redirect_uri')});
  if(p.has('error')){setError('Sign-in did not complete. Restart the connection from ChatGPT.');return}
  setReady(true);
  if(mode==='consent'){
   a.oauth2.publicClient({query:{client_id:p.get('client_id')||''}}).then(({data,error})=>{if(error)setError(error.message||'Unable to identify client');else setClient(data)}).catch(()=>setError('Unable to identify client'));
  }else if(p.has('client_id')){
   a.getSession().then(async ({data})=>{
    if(data?.user){setBusy(true);sessionStorage.removeItem('foodlog-oauth-query');const {error}=await a.oauth2.continue({selected:true});if(error){setError('Authorization link expired; restart from ChatGPT.');setBusy(false)}}
   }).catch(()=>{setError('Unable to check your session');setBusy(false)});
  }
 },[mode,issuer]);
 async function google(){
  if(!auth.current)return;setBusy(true);setError('');
  try{
   const pending=new URLSearchParams(window.location.search).has('client_id');
   if(pending)sessionStorage.setItem('foodlog-oauth-query',window.location.search);
   const {data,error}=await auth.current.signIn.social({provider:'google',callbackURL:pending?'/oauth-return':'/'});
   if(error)throw Error(error.message||'Google sign-in failed');
   if(data?.url&&data?.redirect===false) window.location.assign(data.url);
  }catch(e){setError(e.message);setBusy(false)}
 }
 async function consent(accept){
  setBusy(true);setError('');
  try{const {error}=await auth.current.oauth2.consent({accept});if(error)throw Error(error.message||'Consent failed')}
  catch(e){setError(e.message);setBusy(false)}
 }
 let redirectHost='';try{if(query?.redirect)redirectHost=new URL(query.redirect).host}catch{}
 return <main style={{maxWidth:500}}><header><a className="brand" href="/">✳ Foodlog</a></header>
 <section className="panel" style={{marginTop:30}}>
 <h1 style={{fontSize:30}}>{mode==='login'?'Sign in':'Authorize access'}</h1>
 {mode==='login'?<>
 <p className="muted" style={{margin:'12px 0 24px'}}>Connect your private food journal to ChatGPT using your Google account.</p>
 <button type="button" className="secondary" style={{width:'100%',display:'flex',alignItems:'center',justifyContent:'center',gap:12,background:'#fff',border:'1px solid #d1dbce',color:'#202822'}} disabled={busy||!ready} onClick={google}>
 <span aria-hidden="true" style={{fontSize:19,fontWeight:800,color:'#4285f4'}}>G</span>{busy?'Continuing…':'Continue with Google'}
 </button>
 </>:<>
 <p style={{margin:'15px 0'}}>{client?.client_name||client?.name||'Loading client details…'}</p>
 <p className="muted">This grants the client access to add ingredients, log meals, and retrieve your food journal.</p>
 <div style={{overflowWrap:'anywhere',margin:'15px 0',fontSize:14}}><p>Client: {client?.client_uri||query?.redirect||'Unknown'}</p><p>Returns to: {redirectHost||'Unknown'}</p><p>Resource: {query?.resource}</p><p>Scopes: {query?.scope}</p></div>
 {['localhost','127.0.0.1','[::1]'].some(h=>redirectHost===h||redirectHost.startsWith(h+':'))&&<p role="alert">This client returns authorization to your local computer. Approve only if you started it there.</p>}
 <div className="actions"><button onClick={()=>consent(false)} className="secondary" disabled={busy||!client}>Deny</button><button onClick={()=>consent(true)} className="primary" disabled={busy||!client}>Allow access</button></div>
 </>}
 {error&&<p role="alert" style={{marginTop:16,color:'#9d2828'}}>{error}</p>}
 </section></main>
}
