import {SemanticLiteClient} from '../semantic/client.js';
export class LanguageSemanticClient {
  constructor({language,multilingual,specialist=null,onStatus}){
    this.language=language;this.multilingual=multilingual;this.specialist=specialist;this.japanese=new SemanticLiteClient({onStatus});
  }
  get active(){
    const locale=this.language();
    // Exactly the original model routes for Japanese and auto-multilingual.
    // Exactly one ASR mode retains Whisper (auto multilingual 'en').
    return locale==='ja'?this.japanese:
      locale==='en'?this.multilingual:this.specialist;
  }
  get ready(){return Boolean(this.active?.ready);}
  async prepare(){
    const client=this.active;
    if(!client)throw Error('Semantic client for selected language is unavailable');
    return client.prepare();
  }
  async predict(text,options={}){
    const locale=this.language(),client=this.active;
    if(!client)throw Error('Semantic client for selected language is unavailable');
    return client.predict(text,{...options,language:locale==='en'?(client.lastDetectedSemanticLanguage||client.cachedSpokenLanguage||'en'):locale});
  }
  // Stop work on all owned routes, not only the currently selected locale.
  // cancelPending preserves already-prepared idle clients.
  clients(){return new Set([this.japanese,this.multilingual,this.specialist].filter(Boolean));}
  cancel(){for(const client of this.clients())client.cancel();}
  cancelPending(){for(const client of this.clients())client.cancelPending();}
}
