"use strict";
const $=id=>document.getElementById(id);
const utf=s=>new TextEncoder().encode(s);
const randomBytes=n=>crypto.getRandomValues(new Uint8Array(n));
const hex=b=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
const hostOK=s=>typeof s==='string' && s.length<=253 &&
 /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+hivemq\.cloud$/.test(s);
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
const un64=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
async function wrapKey(pass,salt){
 const base=await crypto.subtle.importKey("raw",utf(pass),"PBKDF2",false,["deriveKey"]);
 return crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",iterations:600000,salt},
   base,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
const fileAlgo=iv=>({name:"AES-GCM",iv,additionalData:utf("UIRS4.profile/v1"),tagLength:128});
