import pg from 'pg';

// DATE is returned as a YYYY-MM-DD string as is. Converting it to Date
// shifts the date into the process time zone — 1 December could become 30 November.
pg.types.setTypeParser(1082,(v:string)=>v);
// BIGINT (rupiah, id) as number: our values are far below 2^53.
pg.types.setTypeParser(20,(v:string)=>Number(v));

export type Db=pg.Pool;
export type Tx=pg.PoolClient;
export type Queryable=pg.Pool|pg.PoolClient;

export function createDb(url:string):Db {
  return new pg.Pool({connectionString:url,max:10});
}

export async function withTransaction<T>(db:Db,work:(tx:Tx)=>Promise<T>):Promise<T> {
  const tx=await db.connect();
  try {
    await tx.query('BEGIN');
    const result=await work(tx);
    await tx.query('COMMIT');
    return result;
  } catch(error) {
    await tx.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally {tx.release();}
}
