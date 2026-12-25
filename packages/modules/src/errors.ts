/** An error the user may see: HTTP status + a stable code (translated in the web app). */
export class AppError extends Error {
  constructor(public readonly status:number,public readonly code:string,public readonly detail?:Record<string,unknown>) {super(code);this.name='AppError';}
}
export const notFound=()=>new AppError(404,'TIDAK_DITEMUKAN');
export const forbidden=()=>new AppError(403,'TIDAK_BERWENANG');
