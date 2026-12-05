// Bounded comparison for plain evidence trees, not a general Node util shim.
// Unsupported types, accessors, cycles, sparse arrays and oversize data fail closed.
export function equalEvidence(a,b){
 const stack=[[a,b,0]],left=new WeakSet(),right=new WeakSet();let n=0;
 try{while(stack.length){const [x,y,d]=stack.pop();if(++n>1000000||d>64)return false;
  const tx=typeof x,ty=typeof y;if(tx!==ty)return false;
  if(x===null||y===null||tx!=='object'){
   if(!['undefined','string','boolean','number','object'].includes(tx)||tx==='object'&&(x!==null||y!==null)||tx==='number'&&(!Number.isFinite(x)||!Number.isFinite(y))||!Object.is(x,y))return false;continue;
  }
  // Repeated references are rejected too; evidence is a tree, not a graph.
  if(left.has(x)||right.has(y))return false;left.add(x);right.add(y);
  const ax=Array.isArray(x),ay=Array.isArray(y);if(ax!==ay)return false;
  if(Object.getPrototypeOf(x)!==(ax?Array.prototype:Object.prototype)||Object.getPrototypeOf(y)!==(ay?Array.prototype:Object.prototype))return false;
  const kx=Reflect.ownKeys(x),ky=Reflect.ownKeys(y);if(kx.length!==ky.length||kx.length>1000000-n)return false;
  if(ax&&(x.length!==y.length||kx.length!==x.length+1))return false;
  for(const k of kx){if(typeof k!=='string'||!Object.hasOwn(y,k))return false;
   if(ax&&k==='length')continue;if(ax&&(!/^(0|[1-9]\d*)$/.test(k)||Number(k)>=x.length))return false;
   const p=Object.getOwnPropertyDescriptor(x,k),q=Object.getOwnPropertyDescriptor(y,k);
   if(!p?.enumerable||!q?.enumerable||!Object.hasOwn(p,'value')||!Object.hasOwn(q,'value'))return false;
   stack.push([p.value,q.value,d+1]);if(stack.length+n>1000000)return false;
  }
 }return true;}catch{return false;}
}
