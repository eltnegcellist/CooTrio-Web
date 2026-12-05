export const HISTORY_LIMIT = 1000;
export function historyEnabled(storage) { return storage.getItem('emma_history_enabled') !== 'false'; }
export function createHistoryEntry(sessionId,japaneseText,englishText,topic,engine='lite') {
  return {schemaVersion:1,id:crypto.randomUUID(),sessionId,createdAt:new Date().toISOString(),japaneseText,englishText,topic:topic||'general',engine,source:'conversation'};
}
export class ConversationHistory {
  constructor(factory=globalThis.indexedDB) { this.factory=factory; this.opening=null; }
  open() {
    if(this.opening)return this.opening;
    if(!this.factory)return Promise.reject(new Error('このブラウザでは履歴を保存できません。'));
    let settled=false;
    const operation=new Promise((resolve,reject)=>{
      const request=this.factory.open('mitsukotoba-conversation-history',1);
      const fail=error=>{
        if(settled)return;
        settled=true;
        if(this.opening===operation)this.opening=null;
        reject(error);
      };
      request.onupgradeneeded=()=>{
        // An abandoned blocked request can resume after a later retry.
        if(settled){request.transaction?.abort();return;}
        request.result.createObjectStore('entries',{keyPath:'id'}).createIndex('createdAt','createdAt');
      };
      request.onsuccess=()=>{
        const db=request.result;
        if(settled){db.close();return;}
        settled=true;
        const clear=()=>{if(this.opening===operation)this.opening=null;};
        db.onversionchange=()=>{db.close();clear();};
        db.onclose=clear;
        resolve(db);
      };
      request.onerror=()=>fail(request.error);
      request.onblocked=()=>fail(new Error('別のタブを閉じて履歴を開き直してください。'));
    }).catch(error=>{
      // Includes synchronous factory.open exceptions. A late failed request
      // must not clear a newer attempt.
      if(this.opening===operation)this.opening=null;
      throw error;
    });
    this.opening=operation;
    return operation;
  }
  async append(entry) {
    const db=await this.open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('entries','readwrite'), store=tx.objectStore('entries');
      store.put(entry);
      const count=store.count();
      count.onsuccess=()=>{
        let excess=count.result-HISTORY_LIMIT;
        if(excess<=0)return;
        const cursor=store.index('createdAt').openCursor();
        cursor.onsuccess=()=>{if(cursor.result&&excess-- >0){cursor.result.delete();cursor.result.continue();}};
      };
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });
  }
  async list() {
    const db=await this.open();
    return new Promise((resolve,reject)=>{
      const request=db.transaction('entries').objectStore('entries').index('createdAt').getAll();
      request.onsuccess=()=>resolve(request.result.reverse());request.onerror=()=>reject(request.error);
    });
  }
  async deleteMany(ids) {
    if(!ids?.length)return;
    const db=await this.open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('entries','readwrite'),store=tx.objectStore('entries');
      for(const id of new Set(ids))store.delete(id);
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });
  }
  async delete(id) {
    const db=await this.open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('entries','readwrite'),store=tx.objectStore('entries');
      if(id===undefined)store.clear();else store.delete(id);
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
      tx.onabort=()=>reject(tx.error||new Error('履歴の削除が中断されました。'));
    });
  }
}
