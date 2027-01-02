// Account Store V2: append-only prepare/commit journal, user isolation, no destructive rollback.
const ACCOUNT_STORE_V2_HISTORY=5;
const ACCOUNT_STORE_V2_WHOLE_ROWS=60;
function createAccountStoreV2_(io) {
  const columns=['userId','commitId','phase','parentRevision','createdAt','reason','beforeJson','afterJson','checksum'];
  const initial=rows=>'legacy:'+io.hash(JSON.stringify(rows));
  function sheet(){return io.sheet('AccountStoreV2',columns)}
  function checksum(r){return io.hash(JSON.stringify([r[0],r[1],r[3],r[4],r[5],r[6],r[7]]))}
  // Every record of the journal is checked. Writes always go through this.
  function state(user){return replay(user,sheet().getDataRange().getValues().slice(1).filter(r=>String(r[0])===user),0)}
  // `skip` older commits were linked by id, parent and checksum only (see recent); their snapshots were not read.
  function replay(user,records,skip){
    const legacy=io.legacy(user);let rows=legacy,revision=initial(legacy);const history=[],prepared=new Map();let seen=0;
    for(const r of records){
      if(r[2]==='PREPARE'){
        if(!r[1])throw Error('STORE_SCHEMA');
        // A prepare row alone never replaces the last committed state.
        prepared.set(String(r[1]),r);continue;
      }
      if(r[2]!=='COMMIT')throw Error('STORE_SCHEMA');
      const p=prepared.get(String(r[1]));
      if(!p||String(p[3])!==revision||String(r[8])!==String(p[8]))throw Error('STORE_SCHEMA');
      prepared.delete(String(p[1]));revision='v2:'+String(p[1]);
      if(++seen<=skip)continue;
      if(String(p[8])!==checksum(p))throw Error('STORE_SCHEMA');
      let before,next;try{before=JSON.parse(p[6]);next=JSON.parse(p[7])}catch(e){throw Error('STORE_SCHEMA')}
      // The first snapshot after skipped ones has no predecessor in memory; its own checksum covers it.
      if(!(skip&&seen===skip+1)&&JSON.stringify(before)!==JSON.stringify(rows))throw Error('STORE_SCHEMA');
      rows=io.validate(next,true);
      history.push({snapshotId:String(p[1]),createdAt:String(p[4]),reason:String(p[5]),holdings:before});
    }
    return {holdings:rows,revision:revision,history:history.slice(-ACCOUNT_STORE_V2_HISTORY).reverse()};
  }
  // Reads for display. The journal only grows and each row can hold two full snapshots, so a long journal is
  // linked from its small columns and snapshots are loaded (and fully checked) for the recent commits only.
  function recent(user){
    const s=sheet(),last=typeof s.getLastRow==='function'?s.getLastRow():0;
    if(last<=ACCOUNT_STORE_V2_WHOLE_ROWS)return replay(user,s.getDataRange().getValues().slice(1).filter(r=>String(r[0])===user),0);
    const head=s.getRange(2,1,last-1,6).getValues(),sums=s.getRange(2,9,last-1,1).getValues(),mine=[];
    head.forEach((r,i)=>{if(String(r[0])===user)mine.push({i,row:[...r,'','',sums[i][0]]})});
    const commits=mine.filter(x=>x.row[2]==='COMMIT'),skip=Math.max(0,commits.length-ACCOUNT_STORE_V2_HISTORY);
    const wanted=new Set(commits.slice(skip).map(x=>String(x.row[1]))),load=mine.filter(x=>wanted.has(String(x.row[1])));
    if(load.length){
      const from=load[0].i,full=s.getRange(from+2,1,load[load.length-1].i-from+1,columns.length).getValues();
      for(const x of load)x.row=full[x.i-from];
    }
    return replay(user,mine.map(x=>x.row),skip);
  }
  function append(values){const s=sheet(),start=s.getLastRow()+1;s.getRange(start,1,1,columns.length).setNumberFormat('@');s.getRange(start,1,1,columns.length).setValues([values]);io.flush();return s.getRange(start,1,1,columns.length).getValues()[0]}
  function commit(user,rows,expectedRevision,confirmReplace,reason,guard){
    return io.lock(function(){
      const before=state(user);
      if(typeof expectedRevision!=='string'||expectedRevision!==before.revision)throw Error('STORE_CONFLICT');
      if(confirmReplace!==true)throw Error('STORE_CONFIRM');
      if(guard)guard(before.holdings);
      const old=JSON.stringify(before.holdings),next=JSON.stringify(rows);
      if(old.length>45000||next.length>45000)throw Error('STORE_SNAPSHOT_TOO_LARGE');
      const id=io.uuid(),p=[user,id,'PREPARE',before.revision,io.now(),reason,old,next,''];p[8]=checksum(p);
      try{
        // Verify durable prepare before making it visible. Only the written row is read back.
        const check=append(p);
        if(!check||String(check[0])!==user||check[1]!==id||check[2]!=='PREPARE'||checksum(check)!==p[8]||check[8]!==p[8])throw Error('STORE_WRITE_FAILED');
        const done=append([user,id,'COMMIT',before.revision,p[4],reason,'','',p[8]]);
        if(!done||String(done[0])!==user||done[1]!==id||done[2]!=='COMMIT'||done[8]!==p[8])throw Error('STORE_WRITE_FAILED');
      }catch(error){
        // A transport can fail after the commit was persisted. Resolve that ambiguity by readback.
        let current;try{current=state(user)}catch(e){throw Error('STORE_RECOVERY_REQUIRED')}
        if(current.revision!=='v2:'+id)throw Error('STORE_WRITE_FAILED');
      }
      return {success:true,count:rows.length,revision:'v2:'+id,snapshotId:id,storeVersion:2,storeEngine:'account-store-v2'};
    });
  }
  function restore(user,id,expectedRevision,confirmReplace){
    // The commit's revision check detects intervening writes after this read.
    const snapshot=io.lock(()=>recent(user).history.find(x=>x.snapshotId===id));
    if(!snapshot)throw Error('STORE_NOT_FOUND');
    return commit(user,io.validate(snapshot.holdings,true),expectedRevision,confirmReplace,'restore');
  }
  return {read:user=>io.lock(()=>recent(user)),inspectUnderLock:recent,verifyUnderLock:state,commit:commit,restore:restore};
}
