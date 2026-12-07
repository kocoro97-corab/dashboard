// Flat scope and revision records only, never general object equality.
const own=(o,k)=>Object.hasOwn(o,k);
const scalar=v=>v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v);
function plain(o){if(!o||typeof o!=='object'||Array.isArray(o))return false;const p=Object.getPrototypeOf(o);return p!==null&&Object.getPrototypeOf(p)===null&&Object.prototype.toString.call(o)==='[object Object]';}
function fields(o){if(!plain(o))return null;const ks=Reflect.ownKeys(o);if(!ks.every(k=>typeof k==='string'&&Object.getOwnPropertyDescriptor(o,k)?.enumerable&&own(Object.getOwnPropertyDescriptor(o,k),'value')&&scalar(Object.getOwnPropertyDescriptor(o,k).value)))return null;return ks;}
function exact(o,keys){const ks=fields(o);return !!ks&&ks.length===keys.length&&keys.every(k=>ks.includes(k));}
export function equalFlatRecord(a,b){const ka=fields(a),kb=fields(b);return !!ka&&!!kb&&ka.length===kb.length&&ka.every(k=>kb.includes(k)&&Object.is(a[k],b[k]));}
export function validScope(s){return exact(s,['owner','account','generation'])||exact(s,['owner','account','generation','expiresAt'])&&Number.isSafeInteger(s.expiresAt)&&s.expiresAt>0;}
export function validPin(p){return exact(p,['revision','validUntil'])&&typeof p.revision==='string';}
export function joinBytes(parts,bytes){if(!Number.isInteger(bytes)||bytes<0||bytes>4096)throw Error('BODY');const out=new Uint8Array(bytes);let offset=0;for(const p of parts){if(!(p instanceof Uint8Array)||offset+p.byteLength>bytes)throw Error('BODY');out.set(p,offset);offset+=p.byteLength;}if(offset!==bytes)throw Error('BODY');return out;}
