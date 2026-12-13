export function withTransaction(db, fn) {
  return db.transaction(fn).immediate();
}