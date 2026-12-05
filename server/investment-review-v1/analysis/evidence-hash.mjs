// Web Crypto SHA-256 of the existing JSON serialization; no change to hash contract.
export async function hashEvidence(value){const text=JSON.stringify(value);if(typeof text!=='string')throw Error('HASH_INPUT');const bytes=new TextEncoder().encode(text);return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');}
