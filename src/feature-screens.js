import {a3TwoSentenceExcerpt, firstEnglishSentence} from './a3-sentence-excerpts.js?v=1';
import {renderReplyTopic} from './reply-display-hint.js';

export {firstEnglishSentence};

export function nextPhrase(phrases,previous,random=Math.random) {
  const choices=phrases.filter(text=>text!==previous);
  const pool=choices.length ? choices : phrases;
  return pool[Math.floor(random()*pool.length)];
}

export function allTopicPhrases(data) {
  return [...new Set((data?.topics||[]).flatMap(topic=>topic.phrases||[]))];
}

// The opening alone does not deliver the core message of these replies.
const CONTEXT_DEPENDENT_OPENINGS=new Set([
  'Too hot?', 'Too cold?', 'Too hot or cold?', 'Hot or cold?', 'Warm or cold?', 'Warm or cool?',
  'Again?', 'Again, again!', 'All right!', 'All right, baby!', 'Go right ahead!',
  'Could that be it?', 'Do you like it?', 'How about this?', 'Is that the end?',
  'Got the toy!', 'Here I am!', 'Here we are!', 'Here we go!', 'Here you are!',
  'Just a moment.', 'Wait a moment.', 'Hold on, sweetheart.', 'No need to rush.',
  "Let's begin!", "Let's do it again.", "Let's follow along!",
  "Let's slow down now.", "Let's stop a moment.", "Let's try it!", "It's time to start.",
  'Give it a try!', 'Okay, okay!', "Okay, let's do it!", "Okay, let's try!",
  'One more go?', 'One more time!', 'One more time?', 'One more try?', 'One more turn?',
  'Oh dear!', 'Oh my!', 'Oh my goodness!', 'Oh, goodness me!', 'Oh, wow!', 'Ooh, wow!',
  'Oops!', 'Oopsie-daisy!', 'Uh-oh!', 'Whoa!', 'Whoops!', 'Wow!', 'Wow, oh wow!', 'Wow, wow, wow!',
  'Ready?', 'Ready, baby?', 'Sure, little one!', 'Sure, why not?', 'That was a lot.',
  "That's everything.", "That's it!", "That's the end.", 'There it is!', 'There you go!',
  'This way, baby!', 'This way, sweetheart!', 'Want to try?', 'Want to try this?',
  'What is it?', "What's going on?", 'Would you like some?', 'Yes!', 'Yes, yes!', "Yes, that's right!",
]);

export function singleSentenceReply(phrase) {
  const first=firstEnglishSentence(phrase);
  if (!CONTEXT_DEPENDENT_OPENINGS.has(first)) return first;
  return a3TwoSentenceExcerpt(phrase)?.text ?? phrase;
}

export function singleSentencePhrases(phrases) {
  return [...new Set(
    (phrases||[]).flatMap(phrase =>
      (String(phrase).match(/[^.!?]+[.!?]+|[^.!?]+$/g)||[])
        .map(sentence=>sentence.trim())
        .filter(Boolean)
    )
  )];
}

export function phrasesForSentenceCount(phrases,sentenceCount) {
  return Number(sentenceCount)===3 ? phrases : singleSentencePhrases(phrases);
}

export function localHistoryStamp(value,locale=undefined) {
  const date=new Date(value);
  if(Number.isNaN(date.getTime())) return {key:'unknown',dateLabel:'日時不明',timeLabel:'--:--'};
  const year=date.getFullYear(),month=date.getMonth()+1,day=date.getDate();
  return {
    key:`${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`,
    dateLabel:new Intl.DateTimeFormat(locale,{year:'numeric',month:'long',day:'numeric',weekday:'short'}).format(date),
    timeLabel:new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit',hour12:false}).format(date)
  };
}

export function installFeatureScreens({stop,prepare,speak,history,isSpeaking,avatar,translate=value=>value,confirmAction=message=>globalThis.confirm(message),describeError=error=>error?.message||'音声の準備または再生に失敗しました。',playSentenceCount=()=>3,setPlaySentenceCount=()=>{},usePartialPlayback=()=>false}) {
  const $=id=>document.getElementById(id);
  const dialog=$('featureDialog'), body=$('featureBody'), title=$('featureTitle');
  let generation=0,kind='',lifecycle=0,transitioning=false,closeConfirmation=null;
  let transitionStop=Promise.resolve();
  function stopTransition(){
    transitionStop=transitionStop.catch(()=>{}).then(()=>stop());
    return transitionStop;
  }
  const button=(value,handler,className='outline-button')=>{
    const el=document.createElement('button');el.type='button';el.textContent=value;el.className=className;el.addEventListener('click',handler);return el;
  };
  const text=(value,tag='p',className='')=>{const el=document.createElement(tag);el.textContent=value;if(className)el.className=className;return el;};
  async function close(){
    const token=++lifecycle;
    generation++;kind='';transitioning=true;
    // Release retained history text immediately, even if stopping fails.
    body.replaceChildren();
    if(dialog.open)dialog.close();
    try{await stopTransition();}catch(error){console.warn('Feature stop failed',error);}
    finally{if(token===lifecycle)transitioning=false;}
  }
  async function requestClose(){
    if(!kind)return;
    const token=lifecycle;
    if(kind!=='play')return close();
    if(closeConfirmation===token)return;
    closeConfirmation=token;
    try{
      const accepted=await confirmAction(translate('おとなの方へ：遊びを終えて戻りますか？会話は自動で始まりません。'),{confirmLabel:'戻る',cancelLabel:'遊びを続ける'});
      if(accepted&&token===lifecycle)return close();
    }catch(error){console.warn('Feature confirmation failed',error);}
    finally{if(closeConfirmation===token)closeConfirmation=null;}
  }
  $('featureClose').addEventListener('click',requestClose);
  dialog.addEventListener('cancel',event=>{event.preventDefault();requestClose();});
  dialog.addEventListener('close',()=>{if(!dialog.open&&kind&&!transitioning)void close();});
  // Hiding the tab is not a request to close the player. Preserve both the
  // chosen topic and the stop control for any replay still being prepared.
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden||!dialog.open||transitioning||kind!=='history')return;
    if(!isSpeaking()&&!body.querySelector('.history-replay[data-playing]'))showHistory();
  });
  async function open(type){
    const token=++lifecycle;
    generation++;kind=type;transitioning=true;body.replaceChildren();
    try{
      await stopTransition();
      if(token!==lifecycle)return false;
      title.textContent=type==='play'?'押して聞く':'会話履歴';
      if(!dialog.open)dialog.showModal();
      return true;
    }catch(error){
      if(token===lifecycle){
        generation++;kind='';body.replaceChildren();
        if(dialog.open)dialog.close();
      }
      console.warn('Feature open failed',error);
      return false;
    }finally{if(token===lifecycle)transitioning=false;}
  }

  async function showHistory(selecting=false){
    const token=++generation;
    const selectedIds=new Set();
    const checkboxes=[];
    let replayId=null, replayButton=null, replayTicket=0;
    body.replaceChildren(
      text(translate('音声の再生が始まった応答の日本語・英語を最大1,000件保存します。録音は保存しません。履歴は「会話履歴を見る・聞く」から削除できます。'),'p','history-description'),
      text(translate('日本語・英語の履歴を日付ごとに表示します。録音は保存せず、再生しても履歴は増えません。'),'p','history-description small muted')
    );
    try {
      const entries=await history.list();
      if(token!==generation)return;
      const toolbar=document.createElement('div');
      toolbar.className='history-toolbar';
      const updateSelection=()=>{
        count.textContent=`${selectedIds.size}件選択中`;
        removeButton.disabled=selectedIds.size===0;
        removeButton.textContent=`${selectedIds.size}件を削除`;
        selectAll.textContent=selectedIds.size===entries.length?'選択を解除':'すべて選択';
      };
      const count=text('0件選択中','span','history-selected-count');
      const selectAll=button('すべて選択',()=>{
        if(selectedIds.size===entries.length)selectedIds.clear();
        else entries.forEach(entry=>selectedIds.add(entry.id));
        checkboxes.forEach(({entry,check})=>{check.checked=selectedIds.has(entry.id);});
        updateSelection();
      },'text-button');
      const removeButton=button('0件を削除',async()=>{
        if(!selectedIds.size)return;
        if(!await confirmAction(translate(`選択した${selectedIds.size}件の履歴を削除しますか？`),{confirmLabel:'削除'}))return;
        try {
          await stop();
          if(token!==generation)return;
          await history.deleteMany([...selectedIds]);
          if(token===generation)showHistory();
        }catch(error){if(token===generation)body.prepend(text(translate('削除できませんでした：')+describeError(error)));}
      },'outline-button');
      if(selecting){
        toolbar.append(count,selectAll,removeButton,button('キャンセル',()=>showHistory(),'text-button'));
        updateSelection();
      }else{
        const deleteMode=button('削除',async()=>{await stop();if(token===generation)showHistory(true);},'outline-button');
        deleteMode.disabled=entries.length===0;
        toolbar.append(deleteMode);
      }
      body.append(toolbar);
      if(!entries.length){body.append(text('履歴はまだありません。'));return;}
      const locale=document.documentElement.lang||undefined;
      const turns=new Map();
      for(const entry of entries){
        const turnKey=entry.turnId ?? entry.id;
        if(!turns.has(turnKey))turns.set(turnKey,[]);
        turns.get(turnKey).push(entry);
      }
      const orderedTurns=[...turns.values()].map(turn=>turn.reverse());
      orderedTurns.sort(([a],[b])=>b.createdAt.localeCompare(a.createdAt));
      let currentDay='';
      for(const turn of orderedTurns){
        const first=turn[0];
        const stamp=localHistoryStamp(first.createdAt,locale);
        if(stamp.key!==currentDay){
          currentDay=stamp.key;
          body.append(text(stamp.dateLabel,'h2','history-date-heading'));
        }
        const card=document.createElement('article');
        card.className='card history-card';
        card.append(text(stamp.timeLabel,'time','history-time'));
        if(first.japaneseText){
          const jp=text('','p','history-japanese');
          const raw=text(first.japaneseText,'bdi');raw.dir='auto';raw.dataset.noI18n='';
          jp.append(text('聞き取った言葉','span','history-label'),raw);
          const topic=text('','span','history-topic');
          renderReplyTopic(topic,first.classifiedRoute || first.topic,locale || 'ja',translate);
          topic.dataset.noI18n='';
          jp.append(topic);
          card.append(jp);
        }
        const replies=document.createElement('ul');
        replies.className='history-replies';
        for(const entry of turn){
          const row=document.createElement('li');
          row.className='history-reply';
          const en=text('','p','history-english');en.dir='ltr';
          const english=text(entry.englishText,'bdi');english.dir='ltr';english.lang='en';english.dataset.noI18n='';
          en.append(english);
          row.append(en);
          if(selecting){
            const check=document.createElement('input');check.type='checkbox';
            check.className='history-select';check.setAttribute('aria-label',`${localHistoryStamp(entry.createdAt,locale).timeLabel}の履歴を選択`);
            check.addEventListener('change',()=>{if(check.checked)selectedIds.add(entry.id);else selectedIds.delete(entry.id);updateSelection();});
            checkboxes.push({entry,check});
            row.append(check);
            row.classList.add('history-selectable');
            row.addEventListener('click',event=>{
              if(event.target===check)return;
              check.checked=!check.checked;
              check.dispatchEvent(new Event('change'));
            });
          }else{
            const replay=button('▶',async()=>{
              const stopping=replayId===entry.id;
              const ticket=++replayTicket;
              if(replayButton){delete replayButton.dataset.playing;replayButton.textContent='▶';replayButton.setAttribute('aria-label','もう一度聞く');}
              replayId=null;replayButton=null;
              if(stopping){await stop();return;}
              replayId=entry.id;replayButton=replay;
              replay.dataset.playing='';
              replay.textContent='■';replay.setAttribute('aria-label','再生を停止');
              try {
                await stop();
                if(token!==generation||ticket!==replayTicket)return;
                await prepare();
                if(token!==generation||ticket!==replayTicket)return;
                await speak(entry.englishText,{recordingText:entry.recordingText||entry.englishText,
                  temperatureDirection:entry.temperatureDirection??null,historyReplay:true});
              }catch(error){
                if(token===generation&&ticket===replayTicket)row.append(text(translate('再生できませんでした：')+describeError(error)));
              }finally{
                if(token===generation&&ticket===replayTicket){
                  replayId=null;replayButton=null;
                  delete replay.dataset.playing;
                  replay.textContent='▶';replay.setAttribute('aria-label','もう一度聞く');
                }
              }
            },'history-replay');
            replay.setAttribute('aria-label','もう一度聞く');
            replay.setAttribute('title','もう一度聞く・再生中は停止');
            row.append(replay);
          }
          replies.append(row);
        }
        card.append(text('再生した英語','span','history-label'),replies);
        body.append(card);
      }
    }catch(error){if(token===generation)body.append(text(translate('履歴を開けませんでした：')+describeError(error)));}
  }

  let topics;
  async function loadTopics(){
    topics ||= await fetch(new URL('../shared/play-topics.json',import.meta.url)).then(response=>{
      if(!response.ok)throw Error('話題を読み込めません');
      return response.json();
    });
    return topics;
  }
  async function showTopics(){
    const token=++generation;
    body.replaceChildren(text('話題を絞ることも、すべての話題を混ぜて遊ぶこともできます。'));
    try {
      const data=await loadTopics();if(token!==generation)return;
      body.append(button('すべての話題',()=>playTopic(null),'primary-button'));
      for(const topic of data.topics)body.append(button(topic.label,()=>playTopic(topic),'outline-button'));
    }catch(error){if(token===generation)body.append(text(describeError(error)));}
  }
  async function startAllTopics(){
    const token=++generation;
    body.replaceChildren(text('親子で一緒に聞いて、まねして、交互に押して遊びましょう。マイクは使いません。'));
    try{
      const data=await loadTopics();if(token!==generation)return;
      await playTopic(null,data);
    }catch(error){if(token===generation)body.append(text(describeError(error)));}
  }
  async function playTopic(topic,loadedData=null){
    const token=++generation;await stop();
    const data=loadedData||await loadTopics();if(token!==generation)return;
    const phrases=topic?.phrases||allTopicPhrases(data);
    const topicLabel=topic?.label||'すべての話題';
    const topicButton=button('話題を変更',async()=>{await stop();if(token===generation)showTopics();});
    topicButton.classList.add('play-topic-change');

    const sentenceToolbar=document.createElement('div');
    sentenceToolbar.className='play-sentence-toolbar';
    sentenceToolbar.append(text('1回','span','play-sentence-prefix'));
    const sentenceButtons=document.createElement('div');
    sentenceButtons.className='play-sentence-toggle';
    const oneButton=button('1文',()=>applySentenceCount(1),'play-sentence-option');
    const threeButton=button('3文',()=>applySentenceCount(3),'play-sentence-option');
    sentenceButtons.append(oneButton,threeButton);
    sentenceToolbar.append(sentenceButtons);

    function renderSentenceCount(){
      const count=playSentenceCount()===3?3:1;
      oneButton.classList.toggle('selected',count===1);
      threeButton.classList.toggle('selected',count===3);
      oneButton.setAttribute('aria-pressed',String(count===1));
      threeButton.setAttribute('aria-pressed',String(count===3));
    }
    function applySentenceCount(count){
      if(isSpeaking())return;
      setPlaySentenceCount(count===3?3:1);
      previous='';
      renderSentenceCount();
    }
    renderSentenceCount();

    const tap=button('声を準備しています…',async()=>{
      if(tap.disabled||isSpeaking())return;
      tap.disabled=true;
      const count=playSentenceCount();
      const partial=count===1 && usePartialPlayback();
      const candidates=partial ? phrases : phrasesForSentenceCount(phrases,count);
      const phrase=nextPhrase(candidates,previous);previous=phrase;
      const shown=partial ? singleSentenceReply(phrase) : phrase;
      englishText.textContent=shown;
      actionLabel.textContent='一緒に聞こう';
      tap.classList.add('is-speaking');
      try{await speak(shown,{recordingText:phrase});}catch(error){if(token===generation)englishText.textContent=translate('再生できませんでした：')+describeError(error);}
      finally{
        if(token===generation){
          tap.classList.remove('is-speaking');
          actionLabel.textContent='押して聞く';
          tap.disabled=false;
        }
      }
    },'play-tap');
    let previous='';
    const actionLabel=text('声を準備しています…','span','play-action-label');
    const englishText=text('','span','play-english-text');englishText.dir='ltr';englishText.lang='en';
    const face=avatar();face.setAttribute('aria-hidden','true');face.classList.add('play-avatar');
    tap.replaceChildren(
      face,
      text(topicLabel,'span','play-topic-label'),
      actionLabel,
      englishText,
      text('親子で一緒に聞く・まねする・交互に押す','small','play-help')
    );
    tap.disabled=true;
    body.replaceChildren(topicButton,sentenceToolbar,tap);
    try{
      await prepare();if(token!==generation)return;
      actionLabel.textContent='押して聞く';tap.disabled=false;
    }catch(error){if(token===generation){
      actionLabel.textContent=translate('準備できませんでした：')+describeError(error);
      body.append(button('再試行',()=>playTopic(topic, data)));
    }}
  }
  $('playButton').addEventListener('click',async()=>{if(await open('play'))startAllTopics();});
  $('historyButton').addEventListener('click',async()=>{if(await open('history'))showHistory();});
  return {isOpen:()=>dialog.open || Boolean(kind)};
}
