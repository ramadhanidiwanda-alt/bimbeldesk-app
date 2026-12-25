import { withTransaction,type Db } from './client.js';

/**
 * Runs `work` with a Db whose every query and every withTransaction() goes to ONE outer transaction
 * (inner transactions become savepoints). The public API uses it so that the module function, the saved
 * Idempotency-Key answer and the audit row are kept together or not at all.
 * Statements are queued: a pg client runs one at a time. Inner transactions must not run side by side.
 */
export async function dalamSatuTransaksi<T>(db:Db,work:(db:Db)=>Promise<T>):Promise<T> {
  return withTransaction(db,async tx=>{
    let antre:Promise<unknown>=Promise.resolve();
    const query=(...a:unknown[])=>{
      const p=antre.then(()=>(tx.query as (...x:unknown[])=>Promise<unknown>).apply(tx,a));
      antre=p.catch(()=>{});
      return p;
    };
    let n=0;
    const connect=async()=>{
      const titik=`dalam_${++n}`;
      const ganti:Record<string,string>={BEGIN:`SAVEPOINT ${titik}`,COMMIT:`RELEASE SAVEPOINT ${titik}`,ROLLBACK:`ROLLBACK TO SAVEPOINT ${titik}`};
      return {query:(sql:unknown,...a:unknown[])=>query(typeof sql==='string'?ganti[sql]??sql:sql,...a),release(){}};
    };
    return work({query,connect} as unknown as Db);
  });
}
