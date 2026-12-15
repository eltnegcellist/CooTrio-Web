import {A3_RECORDING, bindQwenVoiceSetting, selectedEmmaRecording} from './emma-voice-selection.js';
import { installSemanticPanel } from './semantic/panel.js';
import { enhanceChoiceSelect, syncChoiceButtons } from './settings-choice-buttons.js';
import { createSemanticController } from './semantic/controller.js?v=grouped-history';
import { ConversationHistory, historyEnabled, createHistoryEntry } from './conversation-history.js';
import { singleSentenceReply, installFeatureScreens } from './feature-screens.js?v=playback-20261213';
import { SOFT_PALETTES, VIVID_PALETTES, FILLED_PALETTES, normalizeFilledPalette, normalizeSoftPalette, normalizeVividPalette, normalizeColorSettings, shiftingPalette, GRADIENT_CYCLE_MS, GRADIENT_DESCRIPTIONS } from './emma-color-palettes.js';
import { EmmaMicrophone } from './audio-capture.js?v=short-20261213';
import {persistentMicrophoneEnabled, shouldReleaseMicrophoneForReply, compareHiddenMicrophoneSnapshots, HiddenAudioPipelineProbe, foregroundCaptureProblem} from './microphone-continuity.js?v=resume-v145';
import { MoonshineAsrClient } from './asr-client.js';
import { TurnRevisions } from './turn-revisions.js?v=short-20261213';
import { LiteResponseEngine, continuousReplies, isMeaningfulUtterance, isShortCaregiverWord } from './lite-response-engine.js?v=short-20261213';
import { appHistoryState, resolveAppPopScreen, shouldUseBrowserBack, createSafePreferenceStore } from './app-navigation.js';
import { replyDisplayHint, explainReplyContext, renderReplyTopic } from './reply-display-hint.js';
import { inspectMoonshineCacheInventory, inspectMoonshineManifestCache } from './vendor/moonshine/asset-downloader.js';
import { MultilingualClient } from './multilingual/client.js';
import {MOONSHINE_SPECIALIST_LANGUAGES,FIXED_ASR_LANGUAGES,FIXED_ASR_MODELS,createFixedLocaleAsr} from './multilingual/specialist-asr.js';
import { LanguageSemanticClient } from './multilingual/semantic-client.js';
import { installLanguageUI } from './multilingual/ui.js?v=20261212-v1.4.5';
import { describeError } from './multilingual/translations.js?v=20261022-speech-language-redetect-r1';
import { createConfirmation } from './multilingual/confirmation.js';
import { meaningfulSpeech, LANGUAGE_KEY } from './multilingual/core.js';
import { bindVisualCueSettings } from './visual-cue-settings.js';
import {WHISPER_THREAD_KEY,WHISPER_LANGUAGE_MODE_KEY,normalizeThreads,normalizeLanguageDetection} from './multilingual/performance.js';
import {installWhisperPerformanceControls} from './multilingual/performance-controls.js';
import {importAcftModel,hasImportedAcftModel} from './multilingual/acft-model-store.js';
import {chooseEnglishResumeGreeting} from './resume-greeting.js';
import {EmmaBgm, DEFAULT_BGM_VOLUME} from './emma-bgm.js?v=speex-bgm-r1';
import {emmaBgmTracks} from './emma-bgm-tracks.js';
import {AudioPipelineDiagnostics} from './audio-diagnostics.js';
import {PlaybackHistory, detectPlaybackEcho, hasParentSpeechEvidence} from './playback-echo-guard.js';

import { createBlackScreenMode } from './black-screen-mode.js';
const appLocal=createSafePreferenceStore(()=>window.localStorage,{historyFailClosed:true});
const appSession=createSafePreferenceStore(()=>window.sessionStorage);
const blackScreen = createBlackScreenMode({storage:appLocal,onExit:()=>stopEmma(),onReply:()=>forceReplyNow(),canReply:()=>canForceReply()});
const $ = (id) => document.getElementById(id);
const VISUAL_CUE_TRIAL = document.documentElement.dataset.visualCueTrial === 'true';
const ui = {
  onboardingScreen:$('onboardingScreen'), homeScreen:$('homeScreen'), settingsScreen:$('settingsScreen'), whyScreen:$('whyScreen'), aboutScreen:$('aboutScreen'),
  prepareEmmaButton:$('prepareEmmaButton'),
  onboardingProgress:$('onboardingProgress'), onboardingProgressBar:$('onboardingProgressBar'), onboardingProgressText:$('onboardingProgressText'),
  avatar:$('avatar'), statusTitle:$('statusTitle'), statusDetail:$('statusDetail'), busySpinner:$('busySpinner'), tutorialStatusTarget:$('tutorialStatusTarget'),
  progressWrap:$('progressWrap'), progressBar:$('progressBar'), progressText:$('progressText'),
  conversation:$('conversation'), emmaBubble:$('emmaBubble'), reply:$('reply'),
  replyTopic:$('replyTopic'), replyJapanese:$('replyJapanese'),
  mainButton:$('mainButton'), stopButton:$('stopButton'), manualReplyButton:$('manualReplyButton'), enableAudioButton:$('enableAudioButton'),
  autoRespond:$('autoRespond'), endpointMode:$('endpointMode'), aboutButton:$('aboutButton'), settingsButton:$('settingsButton'),
  settingsBackButton:$('settingsBackButton'), whyMitsukotobaButton:$('whyMitsukotobaButton'), whyBackButton:$('whyBackButton'), whyResearchButton:$('whyResearchButton'),
  aboutBackButton:$('aboutBackButton'), onboardingAboutButton:$('onboardingAboutButton'),
  aiBubbleLabel:$('aiBubbleLabel'), aiNameBadge:$('aiNameBadge'),
  aiAvatarFace:$('aiAvatarFace'), onboardingAiIntro:$('onboardingAiIntro'),
  tutorialReplayButton:$('tutorialReplayButton'), tutorialOverlay:$('tutorialOverlay'), tutorialSpotlight:$('tutorialSpotlight'),
  tutorialCard:$('tutorialCard'), tutorialStepLabel:$('tutorialStepLabel'), tutorialTitle:$('tutorialTitle'),
  tutorialBody:$('tutorialBody'), tutorialSkipButton:$('tutorialSkipButton'), tutorialPrimaryButton:$('tutorialPrimaryButton'), tutorialHint:$('tutorialHint'),
  filledPalette:$('filledPalette'), filledPaletteRow:$('filledPaletteRow'), softPalette:$('softPalette'), softPaletteRow:$('softPaletteRow'), colorMode:$('colorMode'), vividPalette:$('vividPalette'), vividPaletteRow:$('vividPaletteRow'), colorModeDescription:$('colorModeDescription'), gradientDescription:$('gradientDescription'),
  keepAwake:$('keepAwake'), keepMicrophone:$('keepMicrophone'), microphoneContinuityStatus:$('microphoneContinuityStatus'), asrModel:$('asrModel'), asrModelStatus:$('asrModelStatus'), runtimeBackend:$('runtimeBackend'),
  storageProtectionStatus:$('storageProtectionStatus'), modelCacheStatus:$('modelCacheStatus'), modelCacheHistoryStatus:$('modelCacheHistoryStatus'),
  developerUnlockTrigger:$('developerUnlockTrigger'), appVersion:$('webBuild'), developerTools:$('developerTools'), fullResetButton:$('fullResetButton'),
  webTimingDiagnostics:$('webTimingDiagnostics'), copyDiagnosticsButton:$('copyDiagnosticsButton'),
  downloadDiagnosticsButton:$('downloadDiagnosticsButton'), clearDiagnosticsButton:$('clearDiagnosticsButton'),
  diagnosticsStatus:$('diagnosticsStatus'),
  semanticEnabled:$('semanticEnabled'), semanticStatus:$('semanticStatus'),
  debugInput:$('debugInput'), debugReplyButton:$('debugReplyButton'),
  noticeDialog:$('noticeDialog'), noticeTitle:$('noticeTitle'), noticeBody:$('noticeBody'), noticeLink:$('noticeLink'), noticeCloseButton:$('noticeCloseButton')
};

const CURRENT_SETUP_REVISION = 'moonshine-streaming-qwen3-prerecorded-1202-v11';
const WEB_BUILD = '20261109-public-v1.4.5';
const DEVELOPMENT_VERSION = 'v1.4.5';
const PUBLIC_BUILD_PREFIX = '20261109-public-';

const STORAGE = {
  setupRevision:'emma_web_setup_revision',
  colorMode:'emma_color_mode',
  vivid:'emma_vivid_palette',
  soft:'emma_soft_palette',
  filled:'emma_filled_palette',
  keepAwake:'emma_keep_awake',
  autoRespond:'emma_auto_respond',
  endpointMode:'emma_endpoint_mode',
  playSentenceCount:'emma_play_sentence_count',
  conversationSentenceCount:'emma_conversation_sentence_count',
  asrModel:'emma_asr_model',
  asrReload:'emma_asr_reload',
  tutorialDone:'emma_web_tutorial_completed_v1',
  modelCacheSnapshot:'emma_moonshine_cache_snapshot_v1',
  modelCacheLoss:'emma_moonshine_cache_loss_v1',
  replyDiversity:'emma_ruri_reply_diversity_v1',
  conversationBgm:'emma_conversation_bgm_v1',
  conversationBgmMode:'emma_conversation_bgm_mode_v3',
  conversationBgmSong:'emma_conversation_bgm_song_v1',
  conversationBgmVolume:'emma_conversation_bgm_volume_v1'
};

// Migrate old public preferences once, then keep explicit developer overrides.
const SETTINGS_DEFAULTS_KEY='emma_settings_defaults_20261027_r2';
try {
  if(appLocal.getItem(SETTINGS_DEFAULTS_KEY)!=='ready') {
    appLocal.setItem(STORAGE.autoRespond,'true');
    appLocal.setItem(STORAGE.endpointMode,'silero');
    appLocal.setItem('emma_history_enabled','true');
    appLocal.setItem(SETTINGS_DEFAULTS_KEY,'ready');
  }
  appLocal.setItem('emma_semantic_enabled','true');
  appLocal.setItem('emma_semantic_mode','semantic');
} catch(error){console.warn('Could not migrate defaults',error);}
// Older public Tiny choices are reset to Small exactly once. Future Tiny
// selections made in hidden developer settings are preserved on reload.
const SMALL_DEFAULT_KEY='emma_asr_small_standard_20261027_r1';
try {
  if(appLocal.getItem(SMALL_DEFAULT_KEY)!=='ready'){
    appLocal.setItem(STORAGE.asrModel,'small');
    appLocal.removeItem('emma_first_run_start_tiny');
    appLocal.removeItem('emma_first_run_high_performance');
    appSession.removeItem(STORAGE.asrReload);
    appLocal.setItem(SMALL_DEFAULT_KEY,'ready');
  }
}catch(error){console.warn('Could not migrate ASR model preference',error);}
// The former public keep-awake toggle is now a developer preference.
// Reset old OFF states once; later explicit developer changes remain sticky.
const WAKE_DEFAULT_KEY='emma_keep_awake_default_20261027_r1';
try {
  if(appLocal.getItem(WAKE_DEFAULT_KEY)!=='ready'){
    appLocal.setItem(STORAGE.keepAwake,'true');
    appLocal.setItem(WAKE_DEFAULT_KEY,'ready');
  }
}catch(error){console.warn('Could not migrate keep-awake default',error);}
if (new URLSearchParams(location.search).has('debug')) document.body.classList.add('debug');

function readStoredJson(key) {
  try {
    const raw=appLocal.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStoredJson(key,value) {
  try { appLocal.setItem(key,JSON.stringify(value)); } catch {}
}

const engine = new LiteResponseEngine({diversityState:readStoredJson(STORAGE.replyDiversity)});
const turnRevisions = new TurnRevisions();
let speculativeEngineSnapshot=null;
function restoreUnspokenTurn(){
  if(speculativeEngineSnapshot){
    engine.restoreTurnState(speculativeEngineSnapshot);
    writeStoredJson(STORAGE.replyDiversity,engine.exportReplyDiversityState());
    speculativeEngineSnapshot=null;
  }
}
function isLiveTurn(revision,epoch){
  return epoch===conversationEpoch && (revision===null || (running && turnRevisions.isCurrent(revision)));
}
let semanticPanel;
let preparingConversation=false;
// The official v0.1.5 release archive contains the split-frontend WASM build;
// the v0.1.5 npm tarball's WASM does not.
let moonshineTranscriber, ttsWorker, mic, wakeLock;
let lastMicrophoneDiagnostics=null;
let moonshineStage='idle';
let asrInfoCache=null, ttsInfoCache=null, ttsWorkerSignature='';
let running=false, workersReady=false, processing=false, speaking=false;
let playbackReservation=null, asrSerial=Promise.resolve(), activeAsr=null;
let replySequence=null;
let manualReplyPending=false;
const CONTINUOUS_REPLY_GAP_MS=6000;
const CONTINUOUS_DUCK_GAIN=.08;
const CONTINUOUS_DUCK_SECONDS=.05;
const CONTINUOUS_RESTORE_SECONDS=.15;
let persistentMicSession=false;
let conversationBgmRequested=false;
let conversationBgmMode='speex';
let conversationBgmSong=null;
let bgmPlaybackUnavailable=false;
let echoEngineUnavailable=false;
let bgmSpeechActive=false;
const conversationBgm=new EmmaBgm(error=>{
  bgmPlaybackUnavailable=true;
  recordRuntimeDiagnosticEvent('background-music-unavailable',error);
  refreshConversationBgmStatus('音楽を再生できませんでした。話しかけることはできます。');
});
const bgmPreview=new EmmaBgm(error=>{
  recordRuntimeDiagnosticEvent('background-music-preview-unavailable',error);
  stopBgmPreview('曲を再生できませんでした。');
});
let lastReplyMicMode='unmeasured';
let foregroundMicCheckPending=false, foregroundMicCheckPromise=null;
let micRestartAttempts=0;
let micRestartFailures=0;
let lastMicRestartError='none';
let hiddenCaptureBaseline=null;
let lastHiddenMicrophoneResult=null;
let hiddenCaptureProbe=null;
let lastHiddenPipelineResult=null;
let hiddenReplies=0;
const audioDiagnostics=new AudioPipelineDiagnostics();
const playbackHistory=new PlaybackHistory();
let hasStartedConversation=false;
let previousEnglishResumeGreeting=null;
let requestSeq=0;
let audioContext=null;
let activeAudioSource=null;
let audioUnlocked=false;
const audioUnlockWaiters=[];
let pendingUtterance=null;
let avatarVisualState='idle';
let avatarBlinkFrame='open';
let avatarMouthLevel='small';
let avatarBlinkTimer=null;
let tutorialStep=null;
let tutorialIntroPlayed=false;
let tutorialUserSpoke=false;
let previousScreen='home';
let whyOriginScreen='settings';
let currentScreen='home';
let appearanceTimer=null;
let developerTapCount=0;
let developerTapTimer=null;
let lastTtsFirstChunkMillis=null;
let lastTtsGenerationCompleteMillis=null;
let lastTtsFirstAudioMillis=null;
let lastTtsTotalMillis=null;
let lastMoonshineDiagnostics=null;
let storagePersistenceState='unknown';
let modelCacheState={
  status:'unknown',
  label:null,
  entryCount:0,
  expectedFiles:null,
  presentFiles:null,
  expectedBytes:null,
  presentBytes:null,
  aliasHits:0,
  missingFiles:[]
};
let previousModelCacheSnapshot=readStoredJson(STORAGE.modelCacheSnapshot);
let lastModelCacheLoss=readStoredJson(STORAGE.modelCacheLoss);
const runtimeDiagnosticEvents=[];
function recordRuntimeDiagnosticEvent(kind,error){
  const value=error instanceof Error ? error : new Error(String(error||kind));
  runtimeDiagnosticEvents.push({
    at:new Date().toISOString(),
    kind,
    name:value.name||'Error',
    message:String(value.message||'').replace(/[\r\n]+/g,' ').slice(0,500),
  });
  if(runtimeDiagnosticEvents.length>30)runtimeDiagnosticEvents.splice(0,runtimeDiagnosticEvents.length-30);
}
window.addEventListener('error',event=>recordRuntimeDiagnosticEvent('error',event.error||event.message));
window.addEventListener('unhandledrejection',event=>recordRuntimeDiagnosticEvent('unhandledrejection',event.reason));
const diagnosticNow=()=>typeof performance!=='undefined'&&typeof performance.now==='function'
  ? performance.now()
  : Date.now();
const audioQueues = new Map();
const history = new ConversationHistory(VISUAL_CUE_TRIAL ? {open:(name,version)=>indexedDB.open(name+'-visual-cue-trial',version)} : globalThis.indexedDB);
let sessionId='', conversationEpoch=0;
const preparedAudio=new Map();
let featureScreens;
// Optional visual module failure must never prevent voice or the existing Emma face.
let visualCue={begin(){},end(){},nextUtteranceFinished(){},stop(){},preload(){}};
function initVisualCues(){
  const enabled=$('visualCueEnabled');
  if(!enabled)return;
  const settings=bindVisualCueSettings({enabled,storage:appLocal,configure:preferences=>visualCue.configure?.(preferences)});
  import('./visual-cue-controller.js?v=20261020-english-illustrations-v2').then(({createVisualCueController})=>{
    visualCue=createVisualCueController();
    settings.apply();
  }).catch(error=>{enabled.checked=false;enabled.disabled=true;recordRuntimeDiagnosticEvent('visual-cue-unavailable',error);});
}
function audioCacheKey(text,recordingText,historyReplay=false){
  return JSON.stringify([getTtsSignature(),text,recordingText,historyReplay]);
}



// Available only in the dedicated test document; normal app behavior is unchanged.
export const visualCueTrial = VISUAL_CUE_TRIAL ? {
  async play(text){
    unlockPlaybackAudioFromGesture();
    await stopEmma();
    const epoch=conversationEpoch;
    await initVoice();
    if(epoch!==conversationEpoch)return;
    showConversation('',text);
    await speakResponse(text);
  },
  preload:text=>visualCue.preload(text),
  stop:stopEmma
} : null;

let multilingualStatus=()=>{};
let multilingual,languageUI,whisperPerformanceControls;
let specialistSemantic=null,specialistAsr=null;
function whisperPerformanceSettings(){
  return {threads:normalizeThreads(appLocal.getItem(WHISPER_THREAD_KEY)),
    languageDetection:normalizeLanguageDetection(appLocal.getItem(WHISPER_LANGUAGE_MODE_KEY))};
}
const confirmAction=createConfirmation({translate:value=>languageUI.translate(value)});
let currentReplyRoute=null;
function refreshReplyContext(){
  if(!languageUI||!ui.replyJapanese)return;
  // The initial on-screen greeting is a real recorded phrase; later response
  // notes are contextual cues, not literal translations of their sentences.
  const language=languageUI.explanationLanguage;
  renderReplyTopic(ui.replyTopic,currentReplyRoute,languageUI.language,languageUI.translate);
  if(currentReplyRoute===null||currentReplyRoute==='greeting'){
    ui.replyJapanese.textContent=language==='zh'?'你好，我是 Emma。':
      languageUI.translate('こんにちは、エマだよ。');
  }else{
    const hint=replyDisplayHint(currentReplyRoute);
    ui.replyJapanese.textContent=explainReplyContext(hint,language,languageUI.translate);
  }
  ui.replyJapanese.hidden=language==='en'||language==='none';
}
let modelSelectionEpoch=0;
let multilingualAsrDiagnostic={stage:'idle',detectedLanguage:null,elapsedMs:null,error:null};
let voicePrefetchDiagnostic={stage:'idle',completed:0,total:0,failed:0,lastFile:null,reason:null};
function initLanguages(){
multilingual=new MultilingualClient({...whisperPerformanceSettings(),onStatus:data=>{
  if(data.stage==='runtime-ready'){
    multilingualAsrDiagnostic.threads=data.threads;
    multilingualAsrDiagnostic.isolated=data.isolated;
    updateWebTimingDiagnostics();return;
  }
  if(data.stage==='speech-language-cached'){
    multilingualAsrDiagnostic.cachedLanguage=data.detectedLanguage;
    return;
  }
  if(data.stage==='speech-language-rollback'){
    multilingualAsrDiagnostic.cachedLanguage=data.cachedLanguage??null;
    multilingualAsrDiagnostic.detectedLanguage=data.detectedLanguage??null;
    return;
  }
  if(data.stage==='asr-timing'){
    Object.assign(multilingualAsrDiagnostic,data.timings||{});
    updateWebTimingDiagnostics();
    return;
  }
  const recognition=data.stage==='detecting-language'||data.stage==='transcribing';
  if(recognition)multilingualAsrDiagnostic.stage=data.stage;
  if(data.detectedLanguage)multilingualAsrDiagnostic.detectedLanguage=data.detectedLanguage;
  const key=data.stage==='progress'?'音声認識モデルをダウンロードしています…':
    data.stage==='detecting-language'?'発話の言語を判定しています…':
    data.stage==='transcribing'?'聞き取っています…':'音声認識を準備しています…';
  languageUI.setStatus(key,{...data,phase:data.stage==='progress'?'download':recognition?'ready':'loading'});
  const percent=data.total?data.loaded/data.total*100:0;
  if(recognition){
    setState('thinking',key,
      data.stage==='detecting-language'?'音声から言語を確認しています。':'Whisperで音声を認識しています。');
  }else{
    showProgress(true,percent,key);showOnboardingProgress(true,percent,key);
    multilingualStatus({...data,message:languageUI.translate(key)});
  }
}});
specialistSemantic=new MultilingualClient({...whisperPerformanceSettings(),semanticOnly:true});
languageUI=installLanguageUI({storage:appLocal,onExplanationsChange:refreshReplyContext,onRedetectSpeechLanguage:()=>{
  multilingual.resetSpeechLanguage();
  multilingualAsrDiagnostic.cachedLanguage=null;
  multilingualAsrDiagnostic.detectedLanguage=null;
  updateWebTimingDiagnostics();
},onChange:async(next,{commit})=>{
  const changedRoute=languageUI.language!==next;
  const epoch=++modelSelectionEpoch;
  await stopEmma();
  if(epoch!==modelSelectionEpoch)return;
  if(changedRoute){
    moonshineTranscriber?.close?.();moonshineTranscriber=null;asrInfoCache=null;workersReady=false;
    semanticPanel?.client.japanese?.cancel();multilingual.cancel();
    if(typeof specialistSemantic!=='undefined')specialistSemantic?.cancel();
    if(typeof specialistAsr!=='undefined' && specialistAsr){await specialistAsr.close();specialistAsr=null;}
  }
  if(epoch!==modelSelectionEpoch)return;
  commit(); // The language picker updates immediately, before model downloading.
  updateConversationBgmSetting();
  updateRuntimeBackend();updateWebTimingDiagnostics();
  whisperPerformanceControls?.apply(next);refreshReplyContext();
  await semanticPanel.setEnabled(true,{prepare:false,mode:'semantic'});
  if(epoch!==modelSelectionEpoch)return;
  if((next==='ja'||(typeof MOONSHINE_SPECIALIST_LANGUAGES!=='undefined'&&MOONSHINE_SPECIALIST_LANGUAGES.includes(next)))&&changedRoute){
    const isolated=await ensureMoonshineIsolation({isCurrent:()=>epoch===modelSelectionEpoch,manualStartAfterReload:true});
    if(!isolated)return;
  }
  if(epoch!==modelSelectionEpoch)return;
  if(appLocal.getItem(STORAGE.setupRevision)!==CURRENT_SETUP_REVISION){
    languageUI.setStatus('初回のみ必要なモデルを準備します',{phase:'ready'});return;
  }
  languageUI.setStatus('モデルを準備しています…',{phase:'loading'});
  ui.mainButton.disabled=true;
  setState('thinking','音声モデルを準備しています','準備中でも言語を変更できます。');
  // Continue model preparation without holding the language controls.
  // A newer selection invalidates this operation's UI updates and results.
  void (async()=>{
    try{
      await initWorkers();
      if(epoch!==modelSelectionEpoch)return;
      languageUI.setStatus('セマンティックモデルを準備しています…',{phase:'semantic-loading'});
      await prepareSemanticForConversation({selectionEpoch:epoch});
      if(epoch!==modelSelectionEpoch)return;
      languageUI.setStatus('モデルの準備ができました',{phase:'ready'});
      setState('idle','準備できました','言語を変更しました。開始ボタンから再開してください。');
    }catch(error){
      if(epoch!==modelSelectionEpoch)return;
      console.error('Language model preparation:',error);
      languageUI.setStatus('モデルを準備できませんでした。再試行してください。',{phase:'error'});
      setState('error','モデルを準備できませんでした','言語を選び直すか、開始ボタンから再試行してください。');
    }finally{
      if(epoch===modelSelectionEpoch){
        ui.mainButton.disabled=false;showProgress(false);showOnboardingProgress(false);
      }
    }
  })();
}});
}
initUi();

function initUi() {
  initVisualCues();
  initLanguages();
  blackScreen.bind(document.getElementById('blackScreenEnabled'));
  if(ui.appVersion){
    const version=ui.appVersion.querySelector('bdi');
    if(version){
      version.textContent=WEB_BUILD.startsWith(PUBLIC_BUILD_PREFIX)
        ? WEB_BUILD.slice(PUBLIC_BUILD_PREFIX.length)
        : DEVELOPMENT_VERSION;
    }else{
      // Existing Visual Cue trial documents still show their diagnostic build.
      const build=document.createElement('bdi');
      build.dir='ltr';build.dataset.noI18n='';build.textContent=WEB_BUILD;
      ui.appVersion.replaceChildren(document.createTextNode('Web build: '),build);
    }
  }
  whisperPerformanceControls=installWhisperPerformanceControls({
    storage:appLocal,
    onChange:async options=>{
      await stopEmma();
      const oldThreads=multilingual.threadPreference;
      multilingual.setPerformance(options);
      multilingualAsrDiagnostic={stage:'idle',detectedLanguage:null,elapsedMs:null,error:null};
      if(oldThreads!==multilingual.threadPreference){
        // The ONNX WASM thread pool is created during model initialization.
        asrInfoCache=null;workersReady=false;moonshineTranscriber=null;
      }
      setState('idle','準備できました','Whisperの設定を変更しました。次の会話で適用されます。');
      updateRuntimeBackend();updateWebTimingDiagnostics();
    },
    onForgetLanguage:()=>{
      multilingual.resetSpeechLanguage();
      multilingualAsrDiagnostic.cachedLanguage=null;
    },
    hasAcftModel:hasImportedAcftModel,
    onImportAcftFile:async file=>{
      await stopEmma();
      await importAcftModel(file);
      multilingual.cancel('ACFT Small model added; restart multilingual ASR');
      asrInfoCache=null;workersReady=false;moonshineTranscriber=null;
      updateRuntimeBackend();updateWebTimingDiagnostics();
      if(languageUI.language!=='ja')await ensureMoonshineIsolation({manualStartAfterReload:true});
    }
  });
  whisperPerformanceControls.apply(languageUI.language);
  refreshReplyContext();
  // Topic detection is always semantic, including saved opt-outs.
  appLocal.setItem('emma_semantic_enabled','true');
  semanticPanel=createSemanticController({engine,storage:appLocal,mode:'semantic',clientFactory:onStatus=>{
    multilingualStatus=onStatus;
    return new LanguageSemanticClient({language:()=>languageUI.language,multilingual,specialist:specialistSemantic,onStatus});
  },beforeChange:async()=>{if(running||preparingConversation||processing||speaking)await stopEmma();}});
  installSemanticPanel({controller:semanticPanel,storage:appLocal});
  semanticPanel.subscribe(({requested,status})=>{
    // There is no semantic ON/OFF switch in normal or developer Settings.
    ui.semanticStatus.textContent=status.message;
    if(languageUI.language!=='ja' && status.error)languageUI.setStatus('モデルを準備できませんでした。再試行してください。');
  });
  const sentenceCount=$('conversationSentenceCount');
  sentenceCount.value=preferredConversationReplyMode();
  sentenceCount.disabled=getTtsSignature()!==A3_RECORDING;
  enhanceChoiceSelect(sentenceCount);
  sentenceCount.addEventListener('change',()=>{
    appLocal.setItem(STORAGE.conversationSentenceCount,sentenceCount.value);
    cancelReplySequence();
  });
  const historyCheckbox=$('historyEnabled');
  historyCheckbox.checked=historyEnabled(appLocal);
  historyCheckbox.addEventListener('change',()=>{
    appLocal.setItem('emma_history_enabled',String(historyCheckbox.checked));
    historyCheckbox.checked=historyEnabled(appLocal);
  });
  featureScreens=installFeatureScreens({
    stop:stopEmma,
    prepare:initVoice,
    speak:speakResponse,
    history,
    isSpeaking:()=>speaking,
    translate:value=>languageUI.translate(value),
    confirmAction,
    describeError:error=>{console.error('Feature screen:',error);return describeError(error,languageUI.language);},
    playSentenceCount:()=>preferredSentenceCount(STORAGE.playSentenceCount),
    setPlaySentenceCount:count=>appLocal.setItem(STORAGE.playSentenceCount,count===3?'3':'1'),
    usePartialPlayback:()=>getTtsSignature()===A3_RECORDING,
    avatar:()=>{ const avatar=ui.avatar.cloneNode(true); avatar.removeAttribute('id'); avatar.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id')); return avatar; }
  });
  const colors = normalizeColorSettings(appLocal.getItem(STORAGE.colorMode), appLocal.getItem(STORAGE.vivid));
  ui.colorMode.value = colors.mode;
  ui.vividPalette.value = colors.vivid;
  ui.softPalette.value = normalizeSoftPalette(appLocal.getItem(STORAGE.soft));
  ui.filledPalette.value = normalizeFilledPalette(appLocal.getItem(STORAGE.filled));
  ui.keepAwake.checked = appLocal.getItem(STORAGE.keepAwake) !== 'false';
  ui.keepMicrophone.checked = persistentMicrophoneEnabled(appLocal);
  updateMicContinuityStatus();
  ui.autoRespond.checked = appLocal.getItem(STORAGE.autoRespond) !== 'false';
  if(ui.endpointMode)ui.endpointMode.value=appLocal.getItem(STORAGE.endpointMode)==='legacy'?'legacy':'silero';
  if(ui.asrModel)ui.asrModel.value=appLocal.getItem(STORAGE.asrModel)==='tiny'?'tiny':'small';
  for(const id of ['colorMode','softPalette','vividPalette','filledPalette','asrModel','endpointMode']) enhanceChoiceSelect($(id));
  updateAsrModelStatus();
  bindEvents();
  updateConversationBgmSetting();
  updateAiNameUi();
  applyAppearance();
  updateAppearanceSettings();
  updateAudioUnlockUi();
  queueMicrotask(()=>ensurePersistentModelStorage({request:false}));
  queueMicrotask(()=>refreshMoonshineCacheInventory());
  renderModelCacheHistoryStatus();

  startAvatarBlinkLoop();
  if(!ui.aiAvatarFace?.querySelector('[data-avatar-frame="emma-face-sleep.svg"]')){
    // An older document supplies the initial status before setState runs.
    ui.statusTitle.textContent=languageUI.translate('呼びかけを始められます');
  }

  if(VISUAL_CUE_TRIAL){
    showScreen('home',{autoStart:false});
    window.history.replaceState(appHistoryState('home'),'',location.href);
    setState('idle','Visual Cue テスト版','「押して聞く」または下の英文を選んで、表示と音声を確認できます。');
    return;
  }

  const reloadedAsr=appSession.getItem(STORAGE.asrReload);
  const needsMicGestureAfterIsolation=appSession.getItem('emma_coi_manual_start')==='1';
  if (appLocal.getItem(STORAGE.setupRevision) === CURRENT_SETUP_REVISION) {
    if(reloadedAsr){
      appSession.removeItem(STORAGE.asrReload);
      showScreen('home',{autoStart:false});
      const label=reloadedAsr==='small' ? 'Small' : 'Tiny';
      setState('idle',`音声認識を${label}に変更しました`,'「呼びかけを始める」を押して呼びかけを再開してください。');
      if(ui.asrModelStatus) ui.asrModelStatus.textContent=`現在：${label}。再読み込みして安全に切り替えました。`;
      if(appLocal.getItem(STORAGE.tutorialDone)!=='true') queueMicrotask(()=>startTutorial());
    } else if(needsMicGestureAfterIsolation) {
      appSession.removeItem('emma_coi_manual_start');
      showScreen('home',{autoStart:false});
      setState('idle','マイクの準備ができました','「呼びかけを始める」を押すと、マイクの許可を確認して呼びかけを始めます。');
      // The isolation reload is expected on some Android browsers. Resume at
      // the real start-button exercise rather than silently losing the coach.
      if(appLocal.getItem(STORAGE.tutorialDone)!=='true') {
        tutorialStep=1;
        tutorialIntroPlayed=true;
        tutorialUserSpoke=false;
        renderTutorial();
      }
    } else if(appLocal.getItem(STORAGE.tutorialDone)==='true') {
      showScreen('home');
    } else {
      showScreen('home',{autoStart:false});
      queueMicrotask(()=>startTutorial());
    }
  } else showScreen('onboarding');
  // Reload renders Home/onboarding again, even when the previous history entry
  // was Settings. Align that entry before pushing the next settings screen.
  window.history.replaceState(appHistoryState(currentScreen),'',location.href);
}

function bindEvents() {
  bindQwenVoiceSetting($('useLegacyQwenVoice'), ui.developerTools, async () => {
    $('conversationSentenceCount').disabled=getTtsSignature()!==A3_RECORDING;
    await stopEmma();
    try { await initVoice(); }
    catch (error) {
      console.error('Emma voice change:', error);
      setState('error','音声を準備できませんでした','接続を確認し、もう一度お試しください。');
    }
  });
  ui.mainButton.addEventListener('click',async()=>{
    unlockPlaybackAudioFromGesture();
    await startEmma();
    if(tutorialStep===1 && running){
      tutorialStep=2;
      tutorialUserSpoke=false;
      renderTutorial();
    }
  });
  ui.stopButton.addEventListener('click', stopEmma);
  $('conversationBgmEnabled')?.addEventListener('change',event=>{
    try {appLocal.setItem(STORAGE.conversationBgm,String(event.currentTarget.checked));} catch {}
  });
  $('conversationBgmMode')?.addEventListener('change',event=>{
    try {appLocal.setItem(STORAGE.conversationBgmMode,event.currentTarget.value);} catch {}
  });
  bindVolumeControl('conversationBgmVolume',STORAGE.conversationBgmVolume,DEFAULT_BGM_VOLUME,volume=>{
    conversationBgm.setVolume(volume);
    bgmPreview.setVolume(volume);
  });
  const songSelect=$('conversationBgmSong');
  if(songSelect){
    songSelect.replaceChildren(...emmaBgmTracks.map(track=>new Option(track.title,track.file)));
    $('conversationBgmSongMode').addEventListener('change',saveConversationBgmSong);
    songSelect.addEventListener('change',saveConversationBgmSong);
    $('bgmPreviewButton').addEventListener('click',toggleBgmPreview);
  }
  ui.manualReplyButton.addEventListener('click', forceReplyNow);
  ui.enableAudioButton?.addEventListener('click',unlockPlaybackAudioFromGesture);
  document.addEventListener('pointerdown',()=>{ if(!audioUnlocked) unlockPlaybackAudioFromGesture(); },{capture:true,passive:true});
  ui.prepareEmmaButton.addEventListener('click',()=>{ unlockPlaybackAudioFromGesture(); prepareFirstRun(); });

  ui.whyMitsukotobaButton.addEventListener('click',()=>{previousScreen='settings';whyOriginScreen='settings';openSubpage('why');});
  ui.whyResearchButton.addEventListener('click',()=>openAbout('why'));
  // The approved-only Visual Cue viewer is packaged on Cloudflare Dev.
  // It is intentionally not an HTML href in the exportable Public shell.
  document.getElementById('whyVisualCueLink')?.addEventListener('click',()=>{
    const url='./visual-cue-guide/?lang='+encodeURIComponent(languageUI.language);
    window.open(url,'_blank','noopener,noreferrer');
  });
  ui.onboardingAboutButton.addEventListener('click',()=>{previousScreen='onboarding';whyOriginScreen='onboarding';openSubpage('why');});
  ui.aboutBackButton.addEventListener('click',backFromSubpage);
  ui.whyBackButton.addEventListener('click',backFromSubpage);
  ui.settingsBackButton.addEventListener('click',backFromSubpage);
  ui.settingsButton.addEventListener('click',async()=>{
    if (running || preparingConversation || speaking || processing) await stopEmma();
    openSubpage('settings');
  });
  let popGeneration=0;
  window.addEventListener('popstate',async(event)=>{
    const token=++popGeneration;
    const target=resolveAppPopScreen(currentScreen,currentScreen==='why'?whyOriginScreen:previousScreen,event.state);
    if(!target)return;
    if(target!=='home'&&(running||preparingConversation||processing||speaking||playbackReservation))await stopEmma();
    if(token===popGeneration)showScreen(target,{autoStart:false});
  });

  ui.noticeCloseButton.addEventListener('click',closeNotice);
  ui.noticeDialog.addEventListener('click',(event)=>{
    if(event.target===ui.noticeDialog) closeNotice();
  });
  document.addEventListener('keydown',(event)=>{
    if(event.key==='Escape'&&!ui.noticeDialog.classList.contains('hidden')) closeNotice();
  });

  ui.colorMode.addEventListener('change',()=>{
    appLocal.setItem(STORAGE.colorMode,ui.colorMode.value);
    applyAppearance();
    updateAppearanceSettings();
  });
  ui.softPalette.addEventListener('change',()=>{
    appLocal.setItem(STORAGE.soft,ui.softPalette.value);
    applyAppearance();
  });
  ui.filledPalette.addEventListener('change',()=>{
    appLocal.setItem(STORAGE.filled,ui.filledPalette.value);
    applyAppearance();
  });
  ui.vividPalette.addEventListener('change',()=>{
    appLocal.setItem(STORAGE.vivid,ui.vividPalette.value);
    applyAppearance();
  });

  ui.keepAwake.addEventListener('change',()=>{
    appLocal.setItem(STORAGE.keepAwake,String(ui.keepAwake.checked));
    if (!ui.keepAwake.checked) {
      wakeLock?.release?.().catch(()=>{});
      wakeLock=null;
    } else if (running) requestWakeLock();
  });
  ui.keepMicrophone.addEventListener('change',()=>{
    appLocal.setItem('emma_web_persistent_microphone_experiment_v1',String(ui.keepMicrophone.checked));
    // Apply to the next reply, even if the conversation was already started.
    // Do not tear down the microphone or attempt another getUserMedia on toggle.
    if(running && mic)persistentMicSession=canPlayConversationBgm()||ui.keepMicrophone.checked;
    updateMicContinuityStatus();
  });

  ui.asrModel?.addEventListener('change',()=>{
    const next=ui.asrModel.value==='small' ? 'small' : 'tiny';
    const current=appLocal.getItem(STORAGE.asrModel)==='tiny' ? 'tiny' : 'small';
    if(next===current) return;

    appLocal.setItem(STORAGE.asrModel,next);
    appSession.setItem(STORAGE.asrReload,next);

    if(ui.asrModelStatus) {
      const label=next==='small' ? 'Small' : 'Tiny';
      ui.asrModelStatus.textContent=`${label}へ切り替えるためみつことばを再読み込みします…`;
    }

    const url=new URL(location.href);
    url.searchParams.set('v',WEB_BUILD);
    url.searchParams.set('asr',next);
    location.replace(url.href);
  });
  // Semantic topic detection has no user-facing toggle.
  ui.endpointMode?.addEventListener('change',async()=>{
    await stopEmma();
    const mode=ui.endpointMode.value==='legacy'?'legacy':'silero';
    appLocal.setItem(STORAGE.endpointMode,mode);
    setState('idle','話し終わりの判定を変更しました','「呼びかけを始める」を押して再開してください。');
  });
  ui.autoRespond.addEventListener('change',()=>{
    appLocal.setItem(STORAGE.autoRespond,String(ui.autoRespond.checked));
    if (!ui.autoRespond.checked){restoreUnspokenTurn();turnRevisions.reset();}
    syncBgmDucking();
    if (ui.autoRespond.checked && pendingUtterance && !processing && !speaking) respondToPendingUtterance();
  });

  ui.developerUnlockTrigger?.addEventListener('click',()=>{
    developerTapCount+=1;
    clearTimeout(developerTapTimer);
    developerTapTimer=setTimeout(()=>{developerTapCount=0;},4000);
    if(developerTapCount>=5){
      developerTapCount=0;
      clearTimeout(developerTapTimer);
      ui.developerTools?.classList.remove('hidden');
    }
  });

  ui.copyDiagnosticsButton?.addEventListener('click',async()=>{
    const report=await buildWebDiagnosticReport();
    try{
      await copyTextToClipboard(report);
      if(ui.diagnosticsStatus)ui.diagnosticsStatus.textContent='診断情報をコピーしました。';
    }catch(error){
      console.error('Diagnostic copy failed:',error);
      if(ui.diagnosticsStatus)ui.diagnosticsStatus.textContent='診断情報をコピーできませんでした。';
    }
  });
  ui.downloadDiagnosticsButton?.addEventListener('click',async()=>{
    const report=await buildWebDiagnosticReport();
    const blob=new Blob([report],{type:'text/plain;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.href=url;
    link.download=`mitsukotoba-web-diagnostics-${new Date().toISOString().replace(/[:.]/g,'-')}.txt`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    if(ui.diagnosticsStatus)ui.diagnosticsStatus.textContent='診断情報をTXTで保存しました。';
  });

  ui.clearDiagnosticsButton?.addEventListener('click',()=>{
    runtimeDiagnosticEvents.length=0;
    lastTtsFirstChunkMillis=null;
    lastTtsGenerationCompleteMillis=null;
    lastTtsFirstAudioMillis=null;
    lastTtsTotalMillis=null;
    updateWebTimingDiagnostics();
    if(ui.diagnosticsStatus)ui.diagnosticsStatus.textContent='直近の診断記録をクリアしました。';
  });

  ui.fullResetButton?.addEventListener('click',async()=>{
    const confirmed=await confirmAction(
      languageUI.translate('みつことばを初期状態に戻します。\n\n赤ちゃんの設定、見た目、初回準備情報、保存音声とモデルのキャッシュを削除します。次回は音声とモデルの再取得が必要です。\n\n実行しますか？'),{confirmLabel:'すべて削除'}
    );
    if(confirmed) location.href='./reset.html?full=1';
  });
  ui.tutorialReplayButton?.addEventListener('click',async()=>{
    if(running || preparingConversation || processing || speaking) await stopEmma();
    showScreen('home',{autoStart:false});
    startTutorial({replay:true});
  });
  ui.tutorialSkipButton?.addEventListener('click',finishTutorial);
  ui.tutorialPrimaryButton?.addEventListener('click',async()=>{
    if(tutorialStep!==0 || tutorialIntroPlayed)return;
    unlockPlaybackAudioFromGesture();
    ui.tutorialPrimaryButton.disabled=true;
    try{
      await ensureWorkersForDebug();
      const played=await speakResponse("Hi, I'm Emma.");
      if(played && tutorialStep===0){
        tutorialIntroPlayed=true;
        tutorialStep=1;
      }
    }catch(error){
      console.error('Tutorial self-introduction failed',error);
    }finally{
      ui.tutorialPrimaryButton.disabled=false;
      renderTutorial();
    }
  });
  window.addEventListener('resize',()=>{ if(tutorialStep!==null) scheduleTutorialSpotlightSync(); });
  window.addEventListener('scroll',()=>{ if(tutorialStep!==null) scheduleTutorialSpotlightSync(); },{passive:true});
  window.visualViewport?.addEventListener('resize',()=>{ if(tutorialStep!==null) scheduleTutorialSpotlightSync(); });
  window.visualViewport?.addEventListener('scroll',()=>{ if(tutorialStep!==null) scheduleTutorialSpotlightSync(); },{passive:true});

  ui.debugReplyButton.addEventListener('click',async()=>{
    const text=ui.debugInput.value.trim();
    if(!text)return;
    showConversation(text,'');
    const epoch=conversationEpoch;
    const response=await semanticPanel.respond(text,'',{isCurrent:()=>epoch===conversationEpoch});
    if(!response)return;
    const {text:english,recordingText}=conversationReply(response.english);
    showConversation(text,english,response.scene);
    await ensureWorkersForDebug();
    await speakResponse(english,{recordingText,temperatureDirection:response.temperatureDirection});
  });

  document.addEventListener('freeze',()=>checkPlaybackContinuity('freeze'));
  document.addEventListener('resume',()=>checkPlaybackContinuity('resume'));
  document.addEventListener('visibilitychange',async()=>{
    checkPlaybackContinuity('visibility');
    if(document.visibilityState==='hidden') {
      requestBackgroundModelContinuation();
      if(running && persistentMicSession && mic){
        hiddenCaptureBaseline={at:Date.now(),stats:mic.getDiagnostics(),replies:hiddenReplies,epoch:conversationEpoch};
        hiddenCaptureProbe=new HiddenAudioPipelineProbe();
        hiddenCaptureProbe.setSampleRate(mic.captureSampleRate || mic.context?.sampleRate);
        hiddenCaptureProbe.setWorkerStart(mic.getVADDiagnostics?.());
        updateMicContinuityStatus();
      }
    } else {
      if(hiddenCaptureBaseline){
        finishHiddenCaptureObservation('visible');
        updateMicContinuityStatus();
      }
      requestForegroundMicrophoneCheck();
      if(running && (ui.keepAwake.checked || blackScreen.active)) await requestWakeLock();
    }
  });
  window.addEventListener('pagehide',()=>{
    conversationBgm.stop();
    stopBgmPreview();
    requestBackgroundModelContinuation();
  },{capture:true});
  window.addEventListener('pageshow',event=>{
    if(event.persisted){
      checkPlaybackContinuity('pageshow');
      startConversationBgm();
      requestForegroundMicrophoneCheck();
    }
  });
}

function requestForegroundMicrophoneCheck() {
  if(!running||document.visibilityState!=='visible')return;
  foregroundMicCheckPending=true;
  void checkForegroundMicrophone();
}

async function checkForegroundMicrophone() {
  if(!foregroundMicCheckPending||foregroundMicCheckPromise||!running||
     preparingConversation||processing||speaking||playbackReservation||document.visibilityState!=='visible')return;
  foregroundMicCheckPending=false;
  const epoch=conversationEpoch;
  const current=()=>running&&epoch===conversationEpoch&&document.visibilityState==='visible';
  foregroundMicCheckPromise=(async()=>{
    const previous=mic;
    let problem=previous?null:'missing-input';
    if(previous) {
      try{await previous.ensureActive();}catch{problem='audio-context-suspended';}
      if(!current())return;
      if(mic!==previous){foregroundMicCheckPending=true;return;}
      if(!problem) {
        const before=previous.getDiagnostics(),vadBefore=previous.getVADDiagnostics();
        await delay(1200);
        if(!current())return;
        if(mic!==previous){foregroundMicCheckPending=true;return;}
        if(preparingConversation||processing||speaking||playbackReservation){foregroundMicCheckPending=true;return;}
        problem=foregroundCaptureProblem(before,previous.getDiagnostics(),vadBefore,previous.getVADDiagnostics());
      }
    }
    if(!problem)return;
    if(preparingConversation||processing||speaking||playbackReservation){foregroundMicCheckPending=true;return;}
    recordRuntimeDiagnosticEvent('foreground-microphone-'+problem,Error(problem));
    setState('thinking','マイクを起動しています','バックグラウンドから戻った後の音声入力を確認しています。');
    // Rebuild the entire capture graph, not only the getUserMedia track:
    // AudioWorklet or the Silero worker may have stalled as well.
    conversationBgm.stop();
    if(previous&&mic===previous) {
      mic=null;
      await previous.stop();
    }
    if(!current())return;
    await startMoonshineCapture();
    if(!current())return;
    const replacement=mic;
    if(!replacement)throw Error('Microphone restart produced no capture');
    await replacement.ensureActive();
    const before=replacement.getDiagnostics(),vadBefore=replacement.getVADDiagnostics();
    await delay(1200);
    if(!current()||mic!==replacement)return;
    if(preparingConversation||processing||speaking||playbackReservation){foregroundMicCheckPending=true;return;}
    const remaining=foregroundCaptureProblem(before,replacement.getDiagnostics(),
      vadBefore,replacement.getVADDiagnostics());
    if(remaining)throw Error('Microphone restart did not recover capture: '+remaining);
    setState('listening',`${getAiName()}が聞いています`,
      languageUI.language==='ja'?'いつもどおり日本語で赤ちゃんへ話しかけてください。':
        '選択した言語で赤ちゃんに話しかけてください。');
  })().catch(async error=>{
    if(!current())return;
    recordRuntimeDiagnosticEvent('foreground-microphone-recovery-failed',error);
    // Do not leave the Stop button and "listening" UI on a dead mic.
    const stopEpoch=conversationEpoch+1;
    await stopEmma();
    if(conversationEpoch===stopEpoch)setState('error','マイクの再開に失敗しました','「呼びかけを始める」を押して再開してください。');
  }).finally(()=>{
    foregroundMicCheckPromise=null;
    if(foregroundMicCheckPending&&running&&document.visibilityState==='visible'&&!playbackReservation)
      void checkForegroundMicrophone();
  });
  return foregroundMicCheckPromise;
}

function showScreen(name,{autoStart=true}={}) {
  if(currentScreen==='settings'&&name!=='settings')stopBgmPreview();
  currentScreen=name;
  for (const key of ['onboarding','home','settings','why','about']) {
    ui[key+'Screen'].classList.toggle('hidden',key!==name);
  }
  window.scrollTo({top:0,behavior:'auto'});

  if(
    autoStart && !VISUAL_CUE_TRIAL &&
    tutorialStep===null &&
    name==='home' &&
    appLocal.getItem(STORAGE.setupRevision)===CURRENT_SETUP_REVISION &&
    appLocal.getItem(STORAGE.tutorialDone)==='true'
  ) {
    const epoch=conversationEpoch;
    queueMicrotask(async()=>{
      if(currentScreen!=='home'||epoch!==conversationEpoch||running || processing || speaking || ui.mainButton.disabled) return;
      const permission=await getMicrophonePermissionState();
      if(currentScreen!=='home'||epoch!==conversationEpoch||tutorialStep!==null)return;
      const sessionGranted=appSession.getItem('emma_mic_session_granted')==='1';
      if(!sessionGranted && permission!=='granted') {
        setState('idle','呼びかけを始められます','「呼びかけを始める」を押すと、マイクを確認して呼びかけを始めます。');
        return;
      }
      if(!running && !processing && !speaking && !ui.mainButton.disabled) {
        startEmma({ auto: true }).catch(error=>console.warn('Emma auto-start:',error));
      }
    });
  }
}

function openSubpage(name) {
  if(currentScreen!==name) {
    // Tutorial replay and startup can show Home without navigating. Keep the
    // current history entry in sync before adding Settings/About, so Back
    // returns to the screen the user actually came from.
    window.history.replaceState(appHistoryState(currentScreen),'',location.href);
    window.history.pushState(appHistoryState(name),'',location.href);
  }
  showScreen(name,{autoStart:false});
}

function backFromSubpage() {
  if(shouldUseBrowserBack(currentScreen,window.history.state)) {
    window.history.back();
    return;
  }
  showScreen(currentScreen==='about'?previousScreen:currentScreen==='why'?whyOriginScreen:'home',{autoStart:false});
}

function openAbout(from) {
  previousScreen=from;
  openSubpage('about');
}

function showNotice(title,body,linkUrl='',linkLabel='') {
  ui.noticeTitle.textContent=title;
  ui.noticeBody.textContent=body;
  if (ui.noticeLink) {
    ui.noticeLink.classList.toggle('hidden',!linkUrl);
    ui.noticeLink.href=linkUrl || '#';
    ui.noticeLink.textContent=linkLabel || '詳しく見る';
  }
  ui.noticeDialog.classList.remove('hidden');
  ui.noticeDialog.setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
  requestAnimationFrame(()=>ui.noticeCloseButton.focus({preventScroll:true}));
}

function closeNotice() {
  ui.noticeDialog.classList.add('hidden');
  ui.noticeDialog.setAttribute('aria-hidden','true');
  document.body.classList.remove('modal-open');
}

async function getMicrophonePermissionState() {
  try {
    if(!navigator.permissions?.query) return 'unknown';
    const status=await navigator.permissions.query({name:'microphone'});
    return status?.state || 'unknown';
  } catch {
    return 'unknown';
  }
}

async function requestMicrophonePermission(timeoutMs=30000) {
  if(!navigator.mediaDevices?.getUserMedia) {
    throw new Error('このブラウザではマイクを利用できません。');
  }

  let timer;
  let stream;
  try {
    stream=await Promise.race([
      navigator.mediaDevices.getUserMedia({
        audio:{channelCount:1,echoCancellation:false,noiseSuppression:false,autoGainControl:false},
        video:false
      }),
      new Promise((_,reject)=>{
        timer=setTimeout(
          ()=>reject(new Error('マイクの許可確認が完了しませんでした。サイト設定でマイクを許可し、Androidで他アプリのバブルやオーバーレイが表示されている場合は閉じてから、もう一度お試しください。')),
          timeoutMs
        );
      })
    ]);
    return true;
  } finally {
    clearTimeout(timer);
    stream?.getTracks?.().forEach(track=>track.stop());
  }
}

function renderStoragePersistenceStatus() {
  if(ui.storageProtectionStatus) {
    ui.storageProtectionStatus.textContent=storagePersistenceState==='persistent'
      ? '保存領域の保護: ON'
      : storagePersistenceState==='best-effort'
        ? '保存領域の保護: OFF（ブラウザが削除する場合があります）'
        : storagePersistenceState==='unsupported'
          ? '保存領域の保護: このブラウザは非対応'
          : '保存領域の保護: 確認中';
  }
  if(moonshineStage==='idle' || moonshineStage==='ready') updateAsrModelStatus();
}

function formatModelMb(value) {
  return Number.isFinite(value) ? `${(value/1_000_000).toFixed(1)} MB` : '';
}

function formatModelCheckTime(value) {
  const date=new Date(value||0);
  if(!Number.isFinite(date.getTime())) return '時刻不明';
  return new Intl.DateTimeFormat('ja-JP',{
    month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'
  }).format(date);
}

function snapshotFromModelCacheState(state=modelCacheState) {
  return {
    checkedAt:new Date().toISOString(),
    label:state.label,
    status:state.status,
    entryCount:Number(state.entryCount)||0,
    expectedFiles:Number.isFinite(state.expectedFiles)?state.expectedFiles:null,
    presentFiles:Number.isFinite(state.presentFiles)?state.presentFiles:null,
    expectedBytes:Number.isFinite(state.expectedBytes)?state.expectedBytes:null,
    presentBytes:Number.isFinite(state.presentBytes)?state.presentBytes:null,
    missingFiles:Array.isArray(state.missingFiles)?[...state.missingFiles]:[],
    storageProtection:storagePersistenceState
  };
}

function isComparableCompleteSnapshot(snapshot,label) {
  return snapshot?.label===label &&
    snapshot?.status==='complete' &&
    Number.isFinite(snapshot.presentFiles) &&
    snapshot.presentFiles===snapshot.expectedFiles;
}

function detectModelCacheLoss(previous,current,{inventoryOnly=false}={}) {
  if(!previous || !current) return null;
  if(!isComparableCompleteSnapshot(previous,current.label||previous.label)) return null;
  const definitelyMissing=inventoryOnly
    ? Number(current.entryCount)===0
    : current.status==='missing' || current.status==='partial';
  if(!definitelyMissing) return null;
  return {
    detectedAt:new Date().toISOString(),
    previous,
    current,
    inventoryOnly:Boolean(inventoryOnly),
    storageProtectionAtDetection:storagePersistenceState
  };
}

function recordModelCacheObservation({inventoryOnly=false}={}) {
  const current=snapshotFromModelCacheState();
  if(inventoryOnly && !current.label) current.label=previousModelCacheSnapshot?.label||null;
  const loss=detectModelCacheLoss(previousModelCacheSnapshot,current,{inventoryOnly});
  if(loss) {
    lastModelCacheLoss=loss;
    writeStoredJson(STORAGE.modelCacheLoss,loss);
  }
  if(!inventoryOnly && current.label && ['complete','partial','missing'].includes(current.status)) {
    previousModelCacheSnapshot=current;
    writeStoredJson(STORAGE.modelCacheSnapshot,current);
  }
  renderModelCacheHistoryStatus();
  return loss;
}

function renderModelCacheHistoryStatus() {
  if(!ui.modelCacheHistoryStatus) return;
  if(lastModelCacheLoss?.previous && lastModelCacheLoss?.current) {
    const prev=lastModelCacheLoss.previous;
    const cur=lastModelCacheLoss.current;
    const prevFiles=Number.isFinite(prev.presentFiles)&&Number.isFinite(prev.expectedFiles)
      ? `${prev.presentFiles}/${prev.expectedFiles}`
      : '確認済み';
    const currentFiles=Number.isFinite(cur.presentFiles)&&Number.isFinite(cur.expectedFiles)
      ? `${cur.presentFiles}/${cur.expectedFiles}`
      : Number(cur.entryCount)===0 ? 'キャッシュ0件' : cur.status;
    const protection=lastModelCacheLoss.storageProtectionAtDetection==='persistent' ? '保護ON' : '保護状態 '+String(lastModelCacheLoss.storageProtectionAtDetection||'不明');
    ui.modelCacheHistoryStatus.textContent=
      `キャッシュ消失を検出: 前回 ${prevFiles}（${formatModelCheckTime(prev.checkedAt)}）→ 今回 ${currentFiles}（${formatModelCheckTime(lastModelCacheLoss.detectedAt)} / ${protection}）`;
    return;
  }
  if(previousModelCacheSnapshot) {
    const prev=previousModelCacheSnapshot;
    const files=Number.isFinite(prev.presentFiles)&&Number.isFinite(prev.expectedFiles)
      ? `${prev.presentFiles}/${prev.expectedFiles}ファイル`
      : prev.status;
    const size=Number.isFinite(prev.expectedBytes)?`・${formatModelMb(prev.expectedBytes)}`:'';
    ui.modelCacheHistoryStatus.textContent=
      `前回確認: Moonshine ${prev.label||''} ${files}${size}（${formatModelCheckTime(prev.checkedAt)}）`;
    return;
  }
  ui.modelCacheHistoryStatus.textContent='前回確認: まだ記録がありません。';
}

function renderModelCacheStatus() {
  if(!ui.modelCacheStatus) return;
  const selected=appLocal.getItem(STORAGE.asrModel)==='tiny' ? 'Tiny' : 'Small';
  const state=modelCacheState;
  if(state.status==='complete' && state.label===selected) {
    ui.modelCacheStatus.textContent=`Moonshine ${selected}: 保存済み ${formatModelMb(state.expectedBytes)}（${state.presentFiles}/${state.expectedFiles}ファイル）`;
  } else if(state.status==='partial' && state.label===selected) {
    ui.modelCacheStatus.textContent=`Moonshine ${selected}: 一部不足（${state.presentFiles}/${state.expectedFiles}ファイル）。不足分は次回取得します。`;
  } else if(state.status==='missing' && state.label===selected) {
    ui.modelCacheStatus.textContent=`Moonshine ${selected}: 未保存。次回利用時に取得します。`;
  } else if(state.status==='unsupported') {
    ui.modelCacheStatus.textContent=`Moonshine ${selected}: キャッシュ状態を確認できません。`;
  } else if(state.entryCount>0) {
    ui.modelCacheStatus.textContent=`Moonshine ${selected}: キャッシュに${state.entryCount}件あります。完全性は会話開始時に確認します。`;
  } else if(state.status==='inventory') {
    ui.modelCacheStatus.textContent=`Moonshine ${selected}: キャッシュは空です。`;
  } else {
    ui.modelCacheStatus.textContent=`Moonshine ${selected}: 保存状態を確認中。`;
  }
}

async function refreshMoonshineCacheInventory() {
  try {
    const inventory=await inspectMoonshineCacheInventory();
    modelCacheState={
      ...modelCacheState,
      status:inventory.supported ? 'inventory' : 'unsupported',
      entryCount:Number(inventory.entryCount)||0
    };
  } catch(error) {
    console.warn('Moonshineキャッシュ一覧を確認できませんでした',error);
    modelCacheState={...modelCacheState,status:'unsupported'};
  }
  renderModelCacheStatus();
  recordModelCacheObservation({inventoryOnly:true});
  if(moonshineStage==='idle' || moonshineStage==='ready') updateAsrModelStatus();
}

async function refreshSelectedMoonshineCache(manifestJson,label,{repairAliases=true}={}) {
  try {
    const result=await inspectMoonshineManifestCache(manifestJson,{repairAliases});
    modelCacheState={
      status:result.status,
      label,
      entryCount:Number(result.entryCount)||0,
      expectedFiles:result.expectedFiles,
      presentFiles:result.presentFiles,
      expectedBytes:result.expectedBytes,
      presentBytes:result.presentBytes,
      aliasHits:result.aliasHits||0,
      missingFiles:Array.isArray(result.missingFiles)?result.missingFiles:[]
    };
  } catch(error) {
    console.warn('Moonshineモデルの保存状態を確認できませんでした',error);
    modelCacheState={...modelCacheState,status:'unsupported',label};
  }
  renderModelCacheStatus();
  recordModelCacheObservation({inventoryOnly:false});
  if(moonshineStage==='idle' || moonshineStage==='ready') updateAsrModelStatus();
  return modelCacheState;
}

async function ensurePersistentModelStorage({request=false}={}) {
  const storage=navigator.storage;
  if(!storage || typeof storage.persisted!=='function') {
    storagePersistenceState='unsupported';
    renderStoragePersistenceStatus();
    return false;
  }
  try {
    let persisted=await storage.persisted();
    if(!persisted && request && typeof storage.persist==='function') {
      persisted=await storage.persist();
    }
    storagePersistenceState=persisted ? 'persistent' : 'best-effort';
  } catch(error) {
    console.warn('モデル保存の永続化状態を確認できませんでした',error);
    storagePersistenceState='unknown';
  }
  renderStoragePersistenceStatus();
  return storagePersistenceState==='persistent';
}

async function clearObsoleteModelCaches() {
  if(typeof caches==='undefined') return;
  const obsoletePatterns=[
    'onnx-community/whisper-tiny',
    'onnx-community/Supertonic-TTS-ONNX',
    '/voices/F3.bin',
    'KittenML__kitten-tts-nano-0.8__',
    'KittenML__kitten-tts-nano-0.8-int8__'
  ];

  try {
    const cacheNames=await caches.keys();
    await Promise.all(cacheNames.map(async cacheName=>{
      const cache=await caches.open(cacheName);
      const requests=await cache.keys();
      await Promise.all(requests.map(request=>{
        const url=request.url;
        return obsoletePatterns.some(pattern=>url.includes(pattern))
          ? cache.delete(request)
          : Promise.resolve(false);
      }));
    }));
  } catch(error) {
    console.warn('旧モデルキャッシュの整理をスキップしました',error);
  }
}

async function prepareFirstRun() {
  if(languageUI.needsChoice)return;
  languageUI.confirm();
  if(ui.prepareEmmaButton.disabled)return;
  const epoch=conversationEpoch,selectionEpoch=modelSelectionEpoch;
  const current=()=>epoch===conversationEpoch&&selectionEpoch===modelSelectionEpoch;
  ui.prepareEmmaButton.disabled=true;
  showOnboardingProgress(true,0,'マイクの使用許可を確認しています…');
  try {
    // Ask for microphone permission immediately while the user's tap is still
    // active. Model preparation can take a long time, after which mobile
    // browsers may no longer show the permission prompt automatically.
    await requestMicrophonePermission();
    if(!current())return;
    // First run always selects Small; Tiny is a developer-only option.
    appLocal.setItem(STORAGE.asrModel,'small');
    if(ui.asrModel)ui.asrModel.value='small';
    await semanticPanel.setEnabled(true,{prepare:false,mode:'semantic'});
    updateAsrModelStatus();
    if(!(await ensureMoonshineIsolation({isCurrent:current})) || !current()) return;
    await ensurePersistentModelStorage({request:true});
    await clearObsoleteModelCaches();
    if(!current())return;
    await initWorkers();
    await ensurePersistentModelStorage({request:true});
    if(!current())return;
    await prepareSemanticForConversation({selectionEpoch});
    if(!current())return;
    // Playback AudioContext is resumed after microphone capture starts.
    appLocal.setItem(STORAGE.setupRevision,CURRENT_SETUP_REVISION);
    showOnboardingProgress(false);
    showProgress(false);
    setBusy(false);
    showScreen('home',{autoStart:false});
    setState('idle','準備できました','使い方を3ステップで確認しましょう。');
    startTutorial();
  } catch(error) {
    if(!current())return;
    console.error(error);
    showOnboardingProgress(true,0,friendlyError(error));
  }finally{
    ui.prepareEmmaButton.disabled=false;
  }
}

async function startEmma({ auto = false } = {}) {
  if(languageUI.needsChoice){showScreen('onboarding');return;}
  if(auto && !appLocal.getItem(LANGUAGE_KEY))return;
  languageUI.confirm();
  if(running || preparingConversation || processing || speaking || featureScreens?.isOpen() || ui.mainButton.disabled) return;
  stopBgmPreview();
  const epoch=++conversationEpoch;
  if(tutorialStep===null)blackScreen.prepare({fullscreen:!auto});
  else blackScreen.close();
  foregroundMicCheckPending=false;
  multilingual?.resetSpeechLanguage();
  multilingualAsrDiagnostic.cachedLanguage=null;
  sessionId=crypto.randomUUID();
  ui.mainButton.disabled=true;
  preparingConversation=true;
  try {
    if(!(await ensureMoonshineIsolation({isCurrent:()=>epoch===conversationEpoch,manualStartAfterReload:true}))) { if(epoch===conversationEpoch)blackScreen.close(); return; }

    // Always try the real microphone first. Do not gate startup on the
    // Permissions API: Android/Brave/Chrome may report "prompt" even when the
    // actual capture path can proceed, and one-time permission must be allowed
    // to show its browser prompt on every new launch.
    running=true;
    conversationBgmRequested=languageUI.language==='ja'&&conversationBgmEnabled();
    conversationBgmMode=preferredConversationBgmMode();
    conversationBgmSong=selectedConversationBgmSong();
    bgmPlaybackUnavailable=false;
    echoEngineUnavailable=false;
    bgmSpeechActive=false;
    refreshConversationBgmStatus();
    persistentMicSession=persistentMicrophoneEnabled(appLocal);
    lastReplyMicMode='unmeasured';
    micRestartAttempts=0;
    micRestartFailures=0;
    lastMicRestartError='none';
    hiddenCaptureBaseline=null;
    lastHiddenMicrophoneResult=null;
    hiddenCaptureProbe=null;
    lastHiddenPipelineResult=null;
    hiddenReplies=0;
    audioDiagnostics.reset();
    updateMicContinuityStatus();
    ui.mainButton.classList.add("hidden");
    ui.stopButton.classList.remove("hidden");
    engine.resetConversationContext();
    setBusy(true);
    setState('thinking','マイクを起動しています','必要なら表示される許可画面でマイクを許可してください。');
    showProgress(true,0,'マイクを開始しています…');
    await startMoonshineCapture();
    if(epoch!==conversationEpoch)return; // startMoonshineCapture owns its local capture cleanup.
    appSession.setItem('emma_mic_session_granted','1');

    // Only after real capture is active do we prepare the local ASR/TTS models.
    // This prevents model startup from blocking the microphone permission UI.
    setState('thinking','みつことばを準備しています','音声認識を準備しています…');
    showProgress(true,0,'音声認識を準備しています…');
    await ensurePersistentModelStorage({request:true});
    await withTimeout(
      initWorkers(),
      330000,
      'みつことばの準備が完了しませんでした。ページを再読み込みして、もう一度お試しください。'
    );
    await ensurePersistentModelStorage({request:true});
    if(epoch!==conversationEpoch)return;
    await prepareSemanticForConversation();

    // The microphone has been open while the models initialize. Discard any
    // partial VAD state gathered during startup. Playback is unlocked only by a
    // real user gesture so mobile browser autoplay policy cannot leave Emma mute.
    if(epoch!==conversationEpoch)return;
    mic?.resetDetector?.();
    await mic?.ensureActive?.();
    if(epoch!==conversationEpoch)return;
    ensureAudioContextCreated();
    updateAudioUnlockUi();

    ui.mainButton.classList.add('hidden');
    ui.stopButton.classList.remove('hidden');
    setBusy(false);
    showProgress(false);
    const isRestart=hasStartedConversation;
    hasStartedConversation=true;
    if(isRestart && tutorialStep===null)await playConversationGreeting(epoch);
    if(epoch!==conversationEpoch)return;
    preparingConversation=false;
    setBusy(processing);
    ui.manualReplyButton.classList.remove('hidden');
    updateAudioUnlockUi();
    startConversationBgm();
    if(ui.keepAwake.checked || blackScreen.requested) await requestWakeLock();
    if(epoch!==conversationEpoch)return;
    if(tutorialStep===null)blackScreen.show();
    else blackScreen.close();
    if(foregroundMicCheckPending){
      await checkForegroundMicrophone();
      if(epoch!==conversationEpoch||!running||processing||speaking||playbackReservation)return;
    }
    setState('listening',`${getAiName()}が聞いています`,
      languageUI.language==='ja'?'いつもどおり日本語で赤ちゃんへ話しかけてください。必要なら「今すぐAIが返事する」で区切れます。':
        '選択した言語で赤ちゃんに話しかけてください。');
  } catch(error) {
    if(epoch!==conversationEpoch)return;
    blackScreen.close();
    console.error(error);
    running=false;
    stopConversationBgm();
    persistentMicSession=false;
    finishHiddenCaptureObservation('start-failed');
    updateMicContinuityStatus();
    preparingConversation=false;
    ui.stopButton.classList.add("hidden");
    ui.manualReplyButton.classList.add("hidden");
    ui.mainButton.classList.remove("hidden");
    const failedMic=mic;
    if(mic===failedMic)mic=null;
    await failedMic?.stop().catch(()=>{});
    if(epoch!==conversationEpoch)return;
    setBusy(false);
    showProgress(false);
    if(auto) {
      setState('idle','自動開始できませんでした',friendlyError(error),{notice:true});
    } else {
      setState('error','開始できませんでした',friendlyError(error));
    }
    ui.mainButton.disabled=false;
  }
}

async function playConversationGreeting(epoch) {
  // The original four prerecorded resume greetings; no fixed greeting fallback.
  if(tutorialStep!==null)return;
  try {
    const response=await fetch(new URL('../shared/play-topics.json',import.meta.url));
    if(!response.ok) throw Error('挨拶カテゴリの読み込みに失敗しました。');
    const topics=await response.json();
    if(epoch!==conversationEpoch)return;
    const greeting=chooseEnglishResumeGreeting(topics,previousEnglishResumeGreeting);
    if(greeting) {
      // Greeting and regular replies share the selected English recording bank.
      // No Japanese voice or platform speech-synthesis fallback.
      previousEnglishResumeGreeting=greeting;
      showConversation('',greeting,'greeting');
      await speakResponse(greeting);
      if(epoch!==conversationEpoch)return;
    }
  }catch(error) {
    if(epoch===conversationEpoch)console.warn('Recorded English resume greeting unavailable',error);
    // Greeting playback failure must never block resuming microphone capture.
  }
}

async function prepareSemanticForConversation({selectionEpoch=modelSelectionEpoch}={}) {
  if(!semanticPanel.requested)return;
  const unsubscribe=semanticPanel.subscribe(({status})=>{
    if(selectionEpoch!==modelSelectionEpoch)return;
    const loaded=Number(status.loaded)||0,total=Number(status.total)||0;
    const progress=total?Math.min(100,loaded/total*100):0;
    const size=total?` ${(loaded/1e6).toFixed(1)} / ${(total/1e6).toFixed(1)} MB`:'';
    const message=languageUI.translate(status.message||'')+size;
    showProgress(true,progress,message);showOnboardingProgress(true,progress,message);
    if(status.ready)languageUI.setStatus('モデルの準備ができました',{phase:'ready'});
    else if(status.error)languageUI.setStatus('モデルを準備できませんでした。再試行してください。',{phase:'error'});
    else {
      const initializing=(total>0&&loaded>=total)||/開始しています|初期化/.test(status.message||'');
      const phase=initializing?'semantic-initializing':total>0?'semantic-download':'semantic-loading';
      const heading=initializing?'セマンティックモデルを初期化しています…':
        total>0?'セマンティックモデルをダウンロードしています…':'セマンティックモデルを準備しています…';
      languageUI.setStatus(heading,phase==='semantic-download'?{loaded,total,phase}:{phase});
    }
  });
  try {
    const ready=await semanticPanel.prepare({retry:true});
    if(!ready){
      // The controller returns false on error (and on cancellation) without
      // throwing. Never report "ready" or allow conversation startup in
      // Japanese or any other language after failed semantic preparation.
      const detail=semanticPanel.snapshot?.status?.message;
      if(selectionEpoch===modelSelectionEpoch)
        languageUI.setStatus('モデルを準備できませんでした。再試行してください。',{phase:'error'});
      throw Error(detail||languageUI.translate('モデルを準備できませんでした。再試行してください。'));
    }
  }finally{unsubscribe();}
}

async function stopEmma() {
  blackScreen.close();
  foregroundMicCheckPending=false;
  finishHiddenCaptureObservation('session-stopped');
  visualCue.stop();
  const stoppingEpoch=++conversationEpoch;
  cancelReplySequence();
  manualReplyPending=false;
  playbackReservation=null;
  asrSerial=Promise.resolve();
  if(activeAsr){invalidateAsr(activeAsr);activeAsr=null;}
  const hadMultilingualWork=languageUI?.language!=='ja'&&multilingual?.pending?.size>0;
  multilingual?.resetSpeechLanguage();
  multilingualAsrDiagnostic.cachedLanguage=null;
  semanticPanel?.cancelPending();
  if(typeof audioDiagnostics!=='undefined')audioDiagnostics.recordSemanticCancel('stop');
  showProgress(false);showOnboardingProgress(false);
  if(languageUI?.language&&languageUI.language!=='ja'){
    if(multilingual?.ready)languageUI.setStatus('モデルの準備ができました');
    else if(hadMultilingualWork)languageUI.setStatus('準備を中断しました。準備するボタンで再開できます。');
  }
  while(audioUnlockWaiters.length)audioUnlockWaiters.shift()?.();
  running=false;
  bgmSpeechActive=false;
  stopConversationBgm();
  persistentMicSession=false;
  updateMicContinuityStatus();
  preparingConversation=false;
  processing=false;
  speaking=false;
  pendingUtterance=null;
  restoreUnspokenTurn();
  turnRevisions.reset();
  if(typeof playbackHistory!=='undefined')playbackHistory.clear();
  for(const q of audioQueues.values()) {q.generationResolve?.();q.resolve?.();}
  audioQueues.clear();
  if(activeAudioSource){
    try{activeAudioSource.stop();}catch{}
    activeAudioSource=null;
  }
  const finalMicrophone=mic;
  mic=null;
  const finalLock=wakeLock;
  wakeLock=null;
  lastMicrophoneDiagnostics=finalMicrophone?.getDiagnostics?.()||lastMicrophoneDiagnostics;
  finalLock?.release?.().catch(()=>{});
  await finalMicrophone?.stop().catch(()=>{});
  if(stoppingEpoch!==conversationEpoch)return;
  ui.manualReplyButton.classList.add('hidden');
  ui.stopButton.classList.add('hidden');
  ui.mainButton.classList.remove('hidden');
  ui.mainButton.disabled=false;
  setBusy(false);
  setState('idle','Emmaはおやすみ中','下の大きな「呼びかけを始める」を押すと再開できます。');
}

function handleCapturedUtterance(audio,meta=null) {
  if(!running||preparingConversation||((speaking||playbackReservation)&&!playbackReservation?.ducked))return;
  if(!ui.autoRespond.checked && playbackReservation?.ducked)interruptReplyPlayback();
  const overlapped=Boolean(typeof playbackHistory!=='undefined' && meta && playbackHistory.overlappingClips([meta]).length);
  // Keep the previous English illustration through listening, including the parent's speech.
  // During active ducked/pending-speech or post-clip reverberation overlap in auto-respond,
  // defer clearing until acceptNewTurn() so rejected self-echoes/reverb never blank the cue.
  const deferCueClear=ui.autoRespond.checked && Boolean(meta?.shortCandidate || playbackReservation?.ducked || replySequence?.pendingSpeech || overlapped);
  if(!deferCueClear)visualCue.nextUtteranceFinished();
  if(tutorialStep===2){
    tutorialUserSpoke=true;
    // Tutorial must honor the same auto-reply preference as ordinary speech.
    // Otherwise the screen promises automatic replies but waits for a tap.
    if(!ui.autoRespond.checked){
      pendingUtterance={kind:'audio',audio,meta};
      ui.manualReplyButton.classList.remove('hidden');
      setState('understood','話し終わりを検出しました','「今すぐAIが返事する」を押すと返事します。');
      scheduleTutorialSpotlightSync();
      return;
    }
  }
  if(ui.autoRespond.checked){
    // Do not merge a new utterance onto an unverified playback-overlapped fragment (B-3).
    if(turnRevisions.hasUnverifiedOverlap?.()){
      restoreUnspokenTurn();
      turnRevisions.reset();
    }
    const partMeta=meta ? {...meta,overlappedPlayback:overlapped} : {overlappedPlayback:false};
    // An earlier speculative reply has already been invalidated at speech-start.
    // Re-transcribe the complete PCM, never concatenate separately decoded texts.
    const {version,audio:complete}=turnRevisions.append(audio,partMeta);
    transcribeUtterance(complete,{revision:version,captureMeta:partMeta});
  } else {
    if(processing)return;
    pendingUtterance={kind:'audio',audio,meta};
    ui.manualReplyButton.classList.remove('hidden');
    setState('understood','話し終わりを検出しました','「今すぐAIが返事する」を押すと返事します。');
  }
}

function handleSpeechStartDuringPreparation(){
  if(!running||preparingConversation||((speaking||playbackReservation)&&!playbackReservation?.ducked)||
     tutorialStep===2||!ui.autoRespond.checked)return;
  // Never enter continuation-merge mode onto an unverified playback-overlapped part (B-3).
  if(turnRevisions.hasUnverifiedOverlap?.()){
    if(typeof audioDiagnostics!=='undefined')audioDiagnostics.event('turn-replaced',{reason:'unverified-overlap'});
    restoreUnspokenTurn();
    turnRevisions.reset();
    processing=false;
    setBusy(false);
    if(typeof syncBgmDucking==='function')syncBgmDucking();
    return;
  }
  if(!turnRevisions.speechStart())return;
  // The old ASR/Semantic/TTS can finish naturally. Revision checks discard it.
  if(typeof audioDiagnostics!=='undefined')audioDiagnostics.event('turn-continued');
  restoreUnspokenTurn();
  processing=false;
  setBusy(false);
  if(typeof syncBgmDucking==='function')syncBgmDucking();
  setState('endpoint','続きも聞いています…','返答の準備を中断し、続きのことばを聞いています。');
}

function respondToPendingUtterance({manual=false}={}) {
  if(!pendingUtterance||processing||speaking)return false;
  const pending=pendingUtterance;
  pendingUtterance=null;
  if(pending.kind==='audio') {
    transcribeUtterance(pending.audio,{manual,captureMeta:pending.meta||null});
    return true;
  }
  return false;
}

async function respondGenericallyToManualRequest() {
  if(!running||speaking)return;
  processing=true;
  setBusy(true);
  pendingUtterance=null;
  setState('thinking','返事を考えています…',`${getAiName()}が今すぐ話します。`);

  try {
    const response=semanticPanel.respondGeneric('');
    const {text:english,recordingText}=conversationReply(response.english);
    showConversation('',english);
    processing=false;
    setBusy(false);
    const sequence=startReplySequence(response,'');
    if(sequence)await playReplySequence(sequence,{first:true});
    else await speakConversationReply(english,recordingText,'','generic');
  } catch(error) {
    processing=false;
    setBusy(false);
    console.error(error);
    setState('error','返事を作れませんでした',friendlyError(error));
  }
}

function isStopAndListenMode() {
  return running && !preparingConversation && !manualReplyPending && Boolean(speaking || playbackReservation);
}

function syncManualReplyButton() {
  const button=ui.manualReplyButton;
  if(!button)return;
  const stopMode=isStopAndListenMode();
  const labelKey=stopMode ? 'AIの話を止めて話しかける' : '今すぐAIが返事する';
  const label=typeof languageUI!=='undefined' && languageUI?.translate ? languageUI.translate(labelKey) : labelKey;
  if(button.textContent!==label)button.textContent=label;
  button.classList.toggle('stop-and-listen-button',stopMode);
  button.disabled=stopMode ? false : (!canForceReply() || Boolean(processing));
}

function canForceReply() {
  if(isStopAndListenMode())return true;
  return running && !preparingConversation && !manualReplyPending && !processing && !speaking && !playbackReservation;
}

async function forceReplyNow() {
  if(!canForceReply())return;
  const epoch=conversationEpoch;
  if(isStopAndListenMode()){
    const playback=playbackReservation;
    cancelReplySequence();
    turnRevisions.reset();
    pendingUtterance=null;
    if(playback){
      manualReplyPending=true;
      stopReplyPlayback(playback);
      await playback.finished;
      if(epoch!==conversationEpoch || !running)return;
      manualReplyPending=false;
    } else {
      interruptReplyPlayback();
    }
    processing=false;
    speaking=false;
    playbackReservation=null;
    mic?.resetDetector?.();
    if(typeof syncBgmDucking==='function')syncBgmDucking();
    setState('listening',`${getAiName()}が聞いています`,
      languageUI.language==='ja'?'いつもどおり日本語で赤ちゃんへ話しかけてください。':
        '選択した言語で赤ちゃんに話しかけてください。');
    setBusy(false);
    return;
  }
  const playback=playbackReservation;
  if(!playback && respondToPendingUtterance({manual:true}))return;
  let audio=mic?.forceUtterance?.() ?? null;
  cancelReplySequence();
  if(turnRevisions.hasAudio){
    if(turnRevisions.hasUnverifiedOverlap?.()){
      restoreUnspokenTurn();turnRevisions.reset();
    } else {
      // A manual cutoff commits the retained PCM, not just the last fragment.
      audio=audio?turnRevisions.append(audio).audio:turnRevisions.resumeDiscardedContinuation({force:true})?.audio;
      restoreUnspokenTurn();turnRevisions.reset();
    }
  }
  if(!audio){
    await respondGenericallyToManualRequest();
    return;
  }
  pendingUtterance=null;
  if(tutorialStep===2)tutorialUserSpoke=true;
  setState('understood','ここまで聞きました',`${getAiName()}が返事を考えます。`);
  transcribeUtterance(audio,{manual:true});
}

async function startMoonshineCapture() {
  if(mic) return;
  const epoch=conversationEpoch;
  const useBgm=conversationBgmRequested&&!bgmPlaybackUnavailable&&!echoEngineUnavailable;
  const useSpeex=useBgm&&conversationBgmMode==='speex';
  const filterPlayback=useBgm&&conversationBgmMode!=='native';
  const capture=new EmmaMicrophone({
    allowShortSpeech:typeof languageUI!=='undefined' && languageUI?.language==='ja',
    echoCancellation:useBgm&&conversationBgmMode==='native',
    bgmContext:filterPlayback?ensureAudioContextCreated():null,
    // Raw and native capture also use the playback clock. Sharing this clock
    // does not connect the microphone to the speakers or enable BGM.
    getPlaybackContext:()=>ensureAudioContextCreated(),
    aec3:useBgm&&conversationBgmMode==='aec3',
    speex:useSpeex,
    suppressPlaybackEcho:false,
    onAec3Failure:()=>{
      if(epoch!==conversationEpoch || mic!==capture)return;
      echoEngineUnavailable=true;
      bgmSpeechActive=false;
      conversationBgm.stop();
      refreshConversationBgmStatus('AEC3が動作しなかったため、音楽を止めて通常の聞き取りを続けています。');
      cancelReplySequence();
      if(interruptReplyPlayback())setState('listening',`${getAiName()}が聞いています`,'');
    },
    onSpeexFailure:()=>{
      if(epoch!==conversationEpoch || mic!==capture)return;
      echoEngineUnavailable=true;
      bgmSpeechActive=false;
      if(useBgm){
        conversationBgm.stop();
        refreshConversationBgmStatus('SpeexDSPが動作しなかったため、音楽を止めて通常の聞き取りを続けています。');
      }
      cancelReplySequence();
      if(interruptReplyPlayback())setState('listening',`${getAiName()}が聞いています`,'');
    },
    onSpeechActivity:useBgm?active=>{
      if(epoch!==conversationEpoch || mic!==capture)return;
      bgmSpeechActive=Boolean(active);
      if(typeof syncBgmDucking==='function')syncBgmDucking();
      else if(canPlayConversationBgm())conversationBgm.setDucked(Boolean(active));
    }:null,
    clockNowMs:()=>typeof audioDiagnostics!=='undefined'?audioDiagnostics.nowMs():performance.now(),
    isPlaybackActive:()=>Boolean(speaking || playbackReservation),
    endpointMode:appLocal.getItem(STORAGE.endpointMode)==='legacy'?'legacy':'silero',
    onWarning:message=>{if(epoch===conversationEpoch)showNotice('従来方式で会話します',message);},
    onError:async error=>{if(epoch===conversationEpoch){await stopEmma();setState('error','音声の判定が中断しました',error.message);}},
    onState:(state,details)=>{
      if(epoch!==conversationEpoch || !running || preparingConversation || !workersReady || manualReplyPending ||
         ((speaking||playbackReservation)&&!playbackReservation?.interruptible) ||
         (processing && !ui.autoRespond.checked))return;
      if(state==='endpoint') {
        holdReplyForSpeech();
        handleSpeechStartDuringPreparation();
        if(!turnRevisions.continuing)setState('endpoint','聞いています…','話し終わるまで、そのまま話してください。');
      }
      else {
        if(details?.discardedContinuation){
          const resumed=turnRevisions.continuing ? turnRevisions.resumeDiscardedContinuation() : null;
          if(resumed){transcribeUtterance(resumed.audio,{revision:resumed.version});return;}
          if(resumeDiscardedReplySpeech())return;
        }
        setState('listening',`${getAiName()}が聞いています`,
          languageUI.language==='ja'?'いつもどおり日本語で赤ちゃんへ話しかけてください。':
            '選択した言語で赤ちゃんに話しかけてください。');
      }
    },
    onUtterance:(audio,meta)=>{
      if(epoch!==conversationEpoch || preparingConversation || manualReplyPending)return;
      holdReplyForSpeech();
      // Keep the old clip quiet until recognition determines whether to
      // resume it, restart it, or switch to a new topic.
      handleCapturedUtterance(audio,meta);
    },
    onDiagnostic:(event,details)=>{
      if(epoch!==conversationEpoch)return;
      if(typeof audioDiagnostics!=='undefined'){
        if(event==='worklet-stats')audioDiagnostics.recordWorkletStats(details);
        else if(event==='vad-worker')audioDiagnostics.recordVadEvent('vad-worker',details?.pending);
        else if(event==='speech-start'||event==='speech-cancel'||event==='utterance')audioDiagnostics.recordVadEvent(event);
      }
      if(document.visibilityState!=='hidden'||!hiddenCaptureProbe)return;
      if(event==='frame'){
        hiddenCaptureProbe.recordFrame(details);
        tryRecoverHiddenMicrophone(hiddenCaptureProbe);
      }
      else if(event==='vad-worker')hiddenCaptureProbe.recordWorker(details);
      else hiddenCaptureProbe.event(event);
    },
    shouldIgnore:()=>epoch!==conversationEpoch||preparingConversation||!workersReady||manualReplyPending||
      Boolean((speaking||playbackReservation)&&!playbackReservation?.interruptible)||
      (processing&&!ui.autoRespond.checked)
  });
  mic=capture;
  try {
    await capture.start();
    if(typeof audioDiagnostics!=='undefined'){
      audioDiagnostics.attachContext(capture.context);
      audioDiagnostics.updateAecConfig({
        engine:capture.speexReady?'speex':capture.aec3Ready?'aec3':(useBgm&&conversationBgmMode==='native'?'native':useBgm&&conversationBgmMode==='media'?'media':'none'),
        active:Boolean(capture.speexReady||capture.aec3Ready||(useBgm&&conversationBgmMode==='native')),
        sampleRate:capture.captureSampleRate||capture.context?.sampleRate||null,
        resEnabled:Boolean(capture.speexResEnabled),
      });
    }
    if(epoch!==conversationEpoch || !running){
      await capture.stop();
      if(mic===capture)mic=null;
    } else if(conversationBgmRequested && !bgmPlaybackUnavailable && !echoEngineUnavailable) {
      if(canPlayConversationBgm()) {
        persistentMicSession=true;
      } else {
        refreshConversationBgmStatus('この端末ではエコーキャンセルを確認できなかったため、音楽を止めています。');
      }
      startConversationBgm();
    }
  } catch(error) {
    // A rejected getUserMedia call must never leave a non-operational mic object
    // behind; otherwise subsequent attempts silently return at "if (mic)".
    lastMicrophoneDiagnostics=capture.getDiagnostics();
    try { await capture.stop(); } catch(cleanupError) { console.warn('Failed microphone cleanup',cleanupError); }
    if(mic===capture)mic=null;
    throw error;
  }
}

async function initWorkers() {
  const selectionEpoch=modelSelectionEpoch;
  if(!asrInfoCache){
    const asrPreparing='音声認識を準備しています…';
    showProgress(true,0,asrPreparing);
    showOnboardingProgress(true,0,asrPreparing);
    languageUI.setStatus(asrPreparing,{phase:'loading'});
    if(languageUI.language==='ja'){
      const info=await initMoonshine({selectionEpoch});
      if(selectionEpoch!==modelSelectionEpoch)throw Error('Language operation cancelled');
      asrInfoCache=info;
    }
    else if(FIXED_ASR_LANGUAGES.includes(languageUI.language)){
      const locale=languageUI.language;
      const engine=await createFixedLocaleAsr(locale,{voskArchive:['fr','hi'].includes(locale)?
        document.getElementById('localeVoskArchive')?.files?.[0]:null,onProgress:event=>{
        if(selectionEpoch!==modelSelectionEpoch)return;
        if(event.stage==='stage')languageUI.setStatus(asrPreparing,{phase:'loading'});
        if(event.stage==='vosk-model-downloading')
          languageUI.setStatus('音声認識モデルをダウンロードしています…',{phase:'download'});
        if((event.stage==='progress'||event.type==='progress')&&event.total){
          const cached=event.detail?.source==='cache';
          const status=cached?asrPreparing:'音声認識モデルをダウンロードしています…';
          languageUI.setStatus(status,{loaded:event.loaded,total:event.total,phase:cached?'loading':'download'});
          const percent=event.loaded/event.total*100;
          showProgress(true,percent,status);
          showOnboardingProgress(true,percent,status);
        }
        if(event.stage==='vosk-model-preparing')languageUI.setStatus(asrPreparing,{phase:'loading'});
      }});
      if(selectionEpoch!==modelSelectionEpoch){
        engine.close();throw Error('Language operation cancelled');
      }
      specialistAsr=engine;
      moonshineTranscriber=engine;
      asrInfoCache={kind:'fixed-specialist',engine:engine.model,
        architecture:engine.ready?.architecture||engine.family,
        device:'wasm-cpu',language:locale,license:engine.ready?.license||'under-review'};
      languageUI.setStatus('モデルの準備ができました');
    }
    else if(languageUI.language==='en'){
      // This route retains automatic multilingual selection and optional ACFT.
      await multilingual.prepare();
      if(selectionEpoch!==modelSelectionEpoch)throw Error('Language operation cancelled');
      moonshineTranscriber={transcribe:async audio=>(await multilingual.transcribe(audio,languageUI.language)).text,close:()=>multilingual.cancel()};
      const usingAcft=multilingual.asrBackend==='acft';
      asrInfoCache={kind:'whisper',engine:usingAcft?'acft-whisper-small':'whisper-small',
        architecture:usingAcft?'acft-small-adaptive-5s-10s':'whisper-small-multilingual',
        device:'wasm-cpu',threads:multilingual.runtimeInfo?.threads??1};
      languageUI.setStatus('モデルの準備ができました');
    }
    else throw Error('Unsupported ASR language mode');
  }

  await initVoice();
  if(selectionEpoch!==modelSelectionEpoch)throw Error('Language operation cancelled');

  workersReady=true;
  updateRuntimeBackend();
}

let voiceInitialization;
// A dead Worker must settle its own pending requests, not the next voice
// generation or already-prepared audio. A later reply can initialize again.
function failVoiceWorker(worker,error,readyReject){
  if(worker!==ttsWorker)return;
  ttsWorker=null;
  ttsInfoCache=null;
  worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;
  try{worker.terminate();}catch{}
  readyReject?.(error);
  let stoppedPlayback=false;
  for(const [id,q] of audioQueues){
    if(q.worker!==worker||q.generationDone)continue;
    audioQueues.delete(id);
    q.generationReject?.(error);q.reject?.(error);
    stoppedPlayback ||= q.playing;
  }
  if(stoppedPlayback){
    try{
      activeAudioSource?.stop();
      if(activeAudioSource)mic?.shortenPlaybackGate?.(activeAudioSource);
    }catch{}
    while(audioUnlockWaiters.length)audioUnlockWaiters.shift()?.();
  }
}
async function initVoice() {
  if (voiceInitialization) {
    try { await voiceInitialization; }
    catch (error) {
      if (getTtsSignature() === ttsWorkerSignature) throw error;
    }
    if (getTtsSignature() !== ttsWorkerSignature) return initVoice();
    return;
  }
  voiceInitialization=(async()=>{
    const signature=getTtsSignature();
  if(!(ttsWorker && ttsInfoCache && ttsWorkerSignature===signature)){
    if(ttsWorker)failVoiceWorker(ttsWorker,Error('音声の準備を切り替えました。'));
    preparedAudio.clear();
    ttsInfoCache=null;
    ttsWorkerSignature=signature;
    const worker=ttsWorker=new Worker(new URL('./tts-worker.js?v=a3-v6',import.meta.url),{type:'module'});
    const info=await new Promise((resolve,reject)=>{
      const fail=event=>{
        console.error('Recorded audio worker failed:',event);
        failVoiceWorker(worker,Error('音声の準備または再生に失敗しました。'),reject);
      };
      worker.onmessage=event=>{if(worker===ttsWorker)handleTtsMessage(event,resolve,reject);};
      worker.onerror=fail;
      worker.onmessageerror=fail;
      try{worker.postMessage({type:'init',recording:signature});}
      catch(error){failVoiceWorker(worker,error,reject);}
    }).catch(error=>{failVoiceWorker(worker,error);throw error;});
    if(worker!==ttsWorker)throw Error('音声の準備が中断されました。');
    ttsInfoCache=info;
  }

  })();
  try {
    await voiceInitialization;
    if (currentScreen === 'home' && tutorialStep === null &&
        appLocal.getItem(STORAGE.tutorialDone) === 'true') requestVoicePrefetch();
  } finally { voiceInitialization=null;showProgress(false); }
}

async function initMoonshine({selectionEpoch=modelSelectionEpoch}={}) {
  if(moonshineTranscriber && asrInfoCache?.kind==='moonshine')return asrInfoCache;
  const selectedAsr=appLocal.getItem(STORAGE.asrModel)==='tiny'?'tiny':'small';
  const modelLabel=selectedAsr==='tiny'?'Tiny':'Small';
  const started=diagnosticNow();
  const diagnostics={
    cacheReadMs:0,cacheReadBytes:0,cacheFiles:0,cacheMisses:0,
    networkDownloadMs:0,networkDownloadBytes:0,networkFiles:0,
    cacheWriteMs:0,wasmInitMs:null,modelBuildMs:null,totalInitMs:null,lastSource:'unknown'
  };
  lastMoonshineDiagnostics=diagnostics;
  let manifest=null;
  moonshineStage='runtime';
  showMoonshineProgress(0,'音声認識を準備しています…');
  const client=new MoonshineAsrClient({onEvent:event=>{
    if(event.type==='stage'){
      moonshineStage=event.stage;
      showMoonshineProgress(1,'音声認識を準備しています…');
    } else if(event.type==='manifest'){
      manifest=event.manifest;
      // Take the pre-download cache snapshot before releasing Worker initialization.
      refreshSelectedMoonshineCache(manifest,modelLabel,{repairAliases:true})
        .then(()=>{
          diagnostics.cacheManifestBefore={
            status:modelCacheState.status,presentFiles:modelCacheState.presentFiles,
            expectedFiles:modelCacheState.expectedFiles,aliasHits:modelCacheState.aliasHits,
            missingFiles:[...modelCacheState.missingFiles]
          };
        })
        .catch(error=>console.warn('Moonshine cache inventory:',error))
        .finally(()=>client.resumeInit());
    } else if(event.type==='progress'){
      if(selectionEpoch!==modelSelectionEpoch)return;
      moonshineStage='download';
      const loaded=Number(event.loaded)||0,total=Number(event.total)||0;
      const progress=total?Math.max(1,Math.min(96,Math.round(loaded/total*96))):1;
      const detail=event.detail||{};
      const source=detail.source==='cache'?'cache':detail.source==='network'?'network':'unknown';
      diagnostics.lastSource=source;
      const fileName=String(event.file||'').split('/').pop();
      const action=source==='cache'?'端末から読み込んでいます':source==='network'?'ダウンロードしています':'準備しています';
      const sizeText=total?` ${(loaded/1e6).toFixed(1)} / ${(total/1e6).toFixed(1)} MB`:` ${(loaded/1e6).toFixed(1)} MB`;
      const message=`Moonshine 日本語${modelLabel} Streamingを${action}…${sizeText}${fileName?'（'+fileName+'）':''}`;
      const initializing=total>0&&loaded>=total;
      const status=initializing?'音声認識モデルを初期化しています…':
        source==='network'?'音声認識モデルをダウンロードしています…':'音声認識を準備しています…';
      showMoonshineProgress(progress,status,sizeText);
      languageUI?.setStatus(status,
        initializing?{phase:'asr-initializing'}:
          {loaded,total,phase:source==='network'?'asr-download':'asr-loading'});
      if(ui.asrModelStatus)ui.asrModelStatus.textContent=message;
    } else if(event.type==='asset-event'){
      const item=event.event||{};
      if(item.kind==='cache-read'){
        diagnostics.cacheReadMs+=Number(item.durationMs)||0;
        diagnostics.cacheReadBytes+=Number(item.bytes)||0;
        diagnostics.cacheFiles++;
        diagnostics.lastSource='cache';
      } else if(item.kind==='cache-miss')diagnostics.cacheMisses++;
      else if(item.kind==='network-download'){
        diagnostics.networkDownloadMs+=Number(item.durationMs)||0;
        diagnostics.networkDownloadBytes+=Number(item.bytes)||0;
        diagnostics.networkFiles++;
        diagnostics.cacheWriteMs+=Number(item.cacheWriteMs)||0;
        diagnostics.lastSource='network';
      }
    } else if(event.type==='diagnostic'){
      if(event.kind==='wasmInitMs')diagnostics.wasmInitMs=Number(event.durationMs)||0;
      if(event.kind==='model-build')diagnostics.modelBuildMs=Number(event.durationMs)||0;
    } else if(event.type==='warning')console.warn(event.message);
    updateWebTimingDiagnostics();
  }});
  try{
    const result=await client.init({model:selectedAsr});
    if(selectionEpoch!==modelSelectionEpoch){client.close();throw Error('Language operation cancelled');}
    if(manifest){
      await refreshSelectedMoonshineCache(manifest,modelLabel,{repairAliases:true});
      diagnostics.cacheManifestAfter={
        status:modelCacheState.status,presentFiles:modelCacheState.presentFiles,
        expectedFiles:modelCacheState.expectedFiles,aliasHits:modelCacheState.aliasHits,
        missingFiles:[...modelCacheState.missingFiles]
      };
    }
    diagnostics.totalInitMs=diagnosticNow()-started;
    updateWebTimingDiagnostics();
    moonshineStage='ready';
    moonshineTranscriber?.close?.();
    moonshineTranscriber=client;
    showMoonshineProgress(100,'音声認識の準備ができました');
    if(ui.asrModelStatus)ui.asrModelStatus.textContent=
      `現在：${modelLabel}。準備完了。${diagnostics.networkFiles?'必要なモデルを取得しました。':'保存済みモデルを読み込みました。'}`;
    return {kind:'moonshine',engine:'moonshine',model:result.model,architecture:result.architecture,license:'MIT',device:'wasm-cpu',worker:'dedicated'};
  }catch(error){
    client.close();
    moonshineStage='error';
    throw error;
  }
}

function forwardBackgroundDownload(message) {
  if(!message?.url || !message?.cacheName || !message?.cacheKey) return;
  navigator.serviceWorker?.ready
    ?.then(reg => (navigator.serviceWorker.controller || reg.active)?.postMessage({
      type:'track-model-download',
      title:languageUI.translate('モデルをバックグラウンドで準備中'),
      url:message.url,
      cacheName:message.cacheName,
      cacheKey:message.cacheKey,
    }))
    .catch(()=>{});
}

function requestBackgroundModelContinuation() {
  navigator.serviceWorker?.ready
    ?.then(reg => (navigator.serviceWorker.controller || reg.active)?.postMessage({
      type:'start-background-downloads',
    }))
    .catch(()=>{});
}

function showMoonshineProgress(progress,message,detail='') {
  showProgress(true,progress,message,detail);
  showOnboardingProgress(true,progress,message,detail);
}

async function ensureWorkersForDebug() {
  setBusy(true);
  showProgress(true,0,'みつことばの声を準備しています…');
  // Typed speech already has a transcript; it needs TTS, not the ASR runtime.
  await initVoice();
  setBusy(false);
  showProgress(false);
}

function handleTtsMessage(event,readyResolve,readyReject) {
  const m=event.data;
  if(m.type==='background-download-url') {
    forwardBackgroundDownload(m);
    return;
  }
  if(m.type==='prefetch-status'){
    voicePrefetchDiagnostic={
      stage:m.stage||'unknown',completed:Number(m.completed)||0,
      total:Number(m.total)||0,failed:Number(m.failed)||0,
      lastFile:m.lastFile||null,reason:m.reason||m.message||null
    };
    if(m.stage==='partial'||m.stage==='paused'){
      console.warn('Nonfatal recorded-audio prefetch issue:',voicePrefetchDiagnostic);
    }
    return; // Never show a fatal AI/voice error for background cache filling.
  }
  if(m.type==='status') {
    showProgress(true,m.progress??0,m.message||'みつことばの声を準備しています…');
    showOnboardingProgress(true,m.progress??0,m.message||'みつことばの声を準備しています…');
  } else if(m.type==='ready') readyResolve?.(m);
  else if(m.type==='error') {
    const error=new Error(m.message || '音声の準備または再生に失敗しました。');
    readyReject?.(error);
    if(m.requestId){
      const q=audioQueues.get(m.requestId);
      if(q){q.generationReject?.(error);q.reject?.(error);}
    }
    const affected=m.requestId?audioQueues.get(m.requestId):null;
    if(workersReady && (!m.requestId || (affected && (!affected.isCurrent || affected.isCurrent()) &&
       (affected.revision===null || turnRevisions.isCurrent(affected.revision))))) onRuntimeError(error.message);
  } else if(m.type==='audio') enqueueAudio(m);
  else if(m.type==='complete') {
    const q=audioQueues.get(m.requestId);
    if(q){
      if(Number.isInteger(m.total)) q.total=Math.max(q.total,m.total);
      if(q.cacheKey && q.generated?.length){
        const cached=q.generated.slice(0,q.total||q.generated.length).filter(Boolean);
        if(cached.length){
          preparedAudio.delete(q.cacheKey);
          preparedAudio.set(q.cacheKey,{blobs:cached,playbackDurationMs:q.playbackDurationMs});
          if(preparedAudio.size>24)preparedAudio.delete(preparedAudio.keys().next().value);
        }
      }
      q.generationDone=true;
      q.generationResolve?.();
      lastTtsGenerationCompleteMillis=Math.round(diagnosticNow()-q.ttsRequestStartedAt);
      updateWebTimingDiagnostics();
      pumpAudio(m.requestId);
    }
  }
}

// Serialize actual ASR only. Stale PCM is discarded before it enters the
// engine, leaving the latest merged parent utterance to be recognized.
function invalidateAsr(adapter){
  if(!adapter||moonshineTranscriber!==adapter)return;
  moonshineTranscriber=null;asrInfoCache=null;
  if(specialistAsr===adapter)specialistAsr=null;
  try{Promise.resolve(adapter.close?.()).catch(()=>{});}catch{}
}
function queueAsr(audio,{epoch,revision,japanese}){
  const operation=asrSerial.catch(()=>{}).then(async()=>{
    if(!isLiveTurn(revision,epoch))return '';
    if(!moonshineTranscriber)await initWorkers();
    if(!isLiveTurn(revision,epoch))return '';
    const adapter=moonshineTranscriber;
    if(!adapter)throw Error('音声認識を準備できませんでした。');
    activeAsr=adapter;
    try{
      return await withTimeout(adapter.transcribe(audio),japanese?120000:90000,
        japanese?'音声認識が時間内に完了しませんでした。もう一度お試しください。':
          '音声認識が時間内に完了しませんでした。通常のブラウザタブか短い発話で再試行してください。');
    }catch(error){
      // Recreate the selected recognizer on the next turn.
      if(epoch===conversationEpoch)invalidateAsr(adapter);
      throw error;
    }finally{if(epoch===conversationEpoch&&activeAsr===adapter)activeAsr=null;}
  });
  asrSerial=operation;
  return operation;
}

async function transcribeUtterance(audio,{manual=false,revision=null,captureMeta=null}={}) {
  const epoch=conversationEpoch;
  if(!isLiveTurn(revision,epoch)||preparingConversation||
     ((speaking||playbackReservation)&&!playbackReservation?.ducked))return;
  processing=true;
  setBusy(true);
  if(typeof syncBgmDucking==='function')syncBgmDucking();
  const japanese=languageUI.language==='ja';
  const asrStart=diagnosticNow();
  let phase='asr';
  const mlSnapshot=!japanese && typeof multilingual!=='undefined' && multilingual
    ? {hadCached:Boolean(multilingual.cachedSpokenLanguage),prevSemanticLanguage:multilingual.lastDetectedSemanticLanguage??null,expectedEpoch:multilingual.languageCacheEpoch}
    : null;
  recordHiddenPipelineEvent('asr-start');
  if(!japanese)multilingualAsrDiagnostic={stage:'transcribing',detectedLanguage:null,elapsedMs:null,error:null};
  setState('thinking','聞き取っています…',
    japanese?'Moonshineで音声を端末内処理しています。':
      (typeof FIXED_ASR_LANGUAGES!=='undefined' && FIXED_ASR_LANGUAGES.includes(languageUI.language))
        ?'選択した言語の専用ASRで音声を認識しています。':'Whisperで音声を認識しています。');
  try{
    // A separate worker keeps the UI responsive; avoid an endless "Transcribing"
    // state on memory-constrained private browsing sessions.
    const text=await queueAsr(audio,{epoch,revision,japanese});
    if(!isLiveTurn(revision,epoch))return;
    recordHiddenPipelineEvent('asr-complete');
    if(String(text||'').trim())recordHiddenPipelineEvent('asr-nonempty');
    if(!japanese){
      multilingualAsrDiagnostic.stage='complete';
      multilingualAsrDiagnostic.elapsedMs=Math.round(diagnosticNow()-asrStart);
    }
    if(!isLiveTurn(revision,epoch))return;
    if(!japanese)languageUI.setStatus('モデルの準備ができました');
    phase='reply';
    await processTranscript(text,{manual,revision,captureMeta,mlSnapshot});
  }catch(error){
    if(!isLiveTurn(revision,epoch))return;
    if(phase==='asr'){
      recordHiddenPipelineEvent('asr-error');
      if(typeof audioDiagnostics!=='undefined')
        audioDiagnostics.recordAsrResult({charLength:0,hasJa:false,meaningful:false});
    }
    processing=false;
    setBusy(false);
    if(revision!==null){restoreUnspokenTurn();turnRevisions.reset();}
    if(typeof syncBgmDucking==='function')syncBgmDucking();
    console.error(error);
    // P1-3: On ASR failure while a ducked/held reply owns playback, restore the
    // owned clip (or advance once if it naturally completed) instead of aborting playback.
    if(phase==='asr' && replySequence?.pendingSpeech){
      if(!japanese){
        multilingualAsrDiagnostic.stage='error';
        multilingualAsrDiagnostic.elapsedMs=Math.round(diagnosticNow()-asrStart);
        multilingualAsrDiagnostic.error=String(error?.message||error);
      }
      if(resumeDiscardedReplySpeech())return;
      if(replySequence && !replySequence.pendingSpeech){
        setState('listening',`${getAiName()}が聞いています`,'');
        return;
      }
    }
    if(playbackReservation?.ducked){
      if(typeof audioDiagnostics!=='undefined')audioDiagnostics.recordReplyInterrupt('error');
      interruptReplyPlayback();
    }
    cancelReplySequence();
    if(phase==='reply'){
      if(avatarVisualState!=='error')setState('error','返事を作れませんでした',friendlyError(error));
      return;
    }
    if(!japanese){
      multilingualAsrDiagnostic.stage='error';
      multilingualAsrDiagnostic.elapsedMs=Math.round(diagnosticNow()-asrStart);
      multilingualAsrDiagnostic.error=String(error?.message||error);
    }
    if(!japanese)languageUI.setStatus('音声認識でエラーが発生しました');
    setState('error','音声認識でエラーが発生しました',friendlyError(error));
  }finally{
    if(typeof syncBgmDucking==='function')syncBgmDucking();
    if(foregroundMicCheckPending&&!processing&&!speaking)void checkForegroundMicrophone();
  }
}

async function processTranscript(text,{manual=false,revision=null,captureMeta=null,mlSnapshot=null}={}) {
  const epoch=conversationEpoch;
  if(!isLiveTurn(revision,epoch)||(speaking&&!playbackReservation?.ducked))return;
  processing=true;
  setBusy(true);
  if(typeof syncBgmDucking==='function')syncBgmDucking();
  const clean=String(text||'').replace(/\s+/g,' ').trim();
  const japanese=languageUI.language==='ja';
  // A resumed speculative turn may no longer have its original captureMeta.
  // A short first part followed by more speech is judged as a whole.
  const shortCandidate=!manual && japanese && (revision!==null
    ? turnRevisions.singleShortCandidate : captureMeta?.shortCandidate===true);
  const meaningful=japanese
    ? (shortCandidate ? isShortCaregiverWord(clean) : isMeaningfulUtterance(clean))
    : meaningfulSpeech(clean);
  if(typeof audioDiagnostics!=='undefined'){
    audioDiagnostics.recordAsrResult({
      charLength:clean.length,
      hasJa:/[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf]/.test(clean),
      meaningful,
    });
    if(shortCandidate)audioDiagnostics.event('short-speech',{recognized:meaningful});
  }
  if(!meaningful){
    processing=false;setBusy(false);
    if(revision!==null){restoreUnspokenTurn();turnRevisions.reset();}
    if(typeof syncBgmDucking==='function')syncBgmDucking();
    if(replySequence?.pendingSpeech){
      if(!resumeDiscardedReplySpeech())
        setState('listening',`${getAiName()}が聞いています`,'意味のあることばを待っています。');
      return;
    }
    if(playbackReservation?.ducked)interruptReplyPlayback();
    const resumed=resumeReplySequence();
    if(manual && !resumed)await respondGenericallyToManualRequest();
    else setState('listening',`${getAiName()}が聞いています`,'意味のあることばを待っています。');
    return;
  }
  let overlappedClips=[], captureIntervals=[];
  if(!manual && typeof playbackHistory!=='undefined' && typeof detectPlaybackEcho==='function'){
    captureIntervals=revision!==null && typeof turnRevisions!=='undefined' && turnRevisions?.intervals
      ? turnRevisions.intervals() : (captureMeta ? [captureMeta] : []);
    overlappedClips=captureIntervals.length ? playbackHistory.overlappingClips(captureIntervals) : [];
    const echoCheck=overlappedClips.length
      ? detectPlaybackEcho({transcript:clean,language:languageUI.language,overlappedClips})
      : {isEcho:false};
    if(echoCheck.isEcho){
      if(typeof audioDiagnostics!=='undefined')
        audioDiagnostics.recordEchoReject({reason:echoCheck.layer,score:echoCheck.score});
      if(mlSnapshot && typeof multilingual!=='undefined' && multilingual?.rollbackSpeechLanguageIfUnset)
        multilingual.rollbackSpeechLanguageIfUnset(mlSnapshot);
      processing=false;setBusy(false);
      if(revision!==null){restoreUnspokenTurn();turnRevisions.reset();}
      if(typeof syncBgmDucking==='function')syncBgmDucking();
      if(!resumeDiscardedReplySpeech())
        setState('listening',`${getAiName()}が聞いています`,'');
      return;
    }
  }
  const overlappedPlayback=overlappedClips.length>0 ||
    Boolean(captureMeta?.overlappedPlayback) ||
    Boolean(revision!==null && typeof turnRevisions!=='undefined' && turnRevisions?.hasOverlappedPart?.());
  // PlaybackHistory includes a 450 ms tail. A known word from a timed
  // half-duplex capture can start inside that tail. Require real voiced
  // samples and a closed clip, and always run the echo check above first.
  const gatedWord=japanese && !manual && overlappedClips.length>0 &&
    overlappedClips.every(clip=>Number.isFinite(clip.endMs)) &&
    (revision!==null ? turnRevisions.afterPlaybackGate : captureMeta?.afterPlaybackGate) &&
    captureIntervals.some(iv=>Number.isFinite(iv.voicedEndMs) && iv.voicedEndMs>iv.captureStartMs) &&
    isShortCaregiverWord(clean);
  const parentEvidence=gatedWord || (typeof hasParentSpeechEvidence==='function' &&
    hasParentSpeechEvidence({transcript:clean,language:languageUI.language,intervals:captureIntervals,overlappedClips}));
  if(revision!==null && typeof turnRevisions!=='undefined')turnRevisions.markVerified?.();
  const continuedReply=!manual && replySequence?.pendingSpeech ? replySequence : null;
  // pendingSpeech also holds the six-second timer when there is no clip to
  // interrupt. Treat that gap like idle listening, including the reverb guard.
  const interrupting=continuedReply && (playbackReservation?.interruptible || continuedReply.completedWhileListening);
  const requireClassified=Boolean(interrupting || (!manual && overlappedPlayback && !parentEvidence));
  function acceptNewTurn(){
    if(typeof visualCue!=='undefined')visualCue?.nextUtteranceFinished?.();
    if(playbackReservation?.ducked){
      if(typeof audioDiagnostics!=='undefined')audioDiagnostics.recordReplyInterrupt('new-turn');
      interruptReplyPlayback();
    }
    cancelReplySequence();
    setState('understood','わかりました',`${getAiName()}が赤ちゃんへ話しかけます。`);
  }
  if(!requireClassified)acceptNewTurn();
  if(revision!==null)speculativeEngineSnapshot=engine.snapshotTurnState();
  const response=await semanticPanel.respond(clean,'',{
    isCurrent:()=>isLiveTurn(revision,epoch),
    requireClassifiedInput:requireClassified,
    allowFallbackOnReject:()=>Boolean(continuedReply && !continuedReply.repeat && continuedReply.completedWhileListening && (!overlappedPlayback || parentEvidence)),
  });
  if(!isLiveTurn(revision,epoch))return;
  if(!response){
    if(typeof audioDiagnostics!=='undefined')
      audioDiagnostics.recordRejectedRoute({reason:overlappedPlayback?'overlap-interrupt-gate':'interrupt-gate'});
    processing=false;
    setBusy(false);
    restoreUnspokenTurn();
    if(revision!==null)turnRevisions.reset();
    if(continuedReply && replySequence===continuedReply && continuedReply.pendingSpeech){
      if(typeof syncBgmDucking==='function')syncBgmDucking();
      if(!resumeDiscardedReplySpeech())
        setState('listening',`${getAiName()}が聞いています`,'意味のあることばを待っています。');
    } else {
      if(typeof syncBgmDucking==='function')syncBgmDucking();
      setState('listening',`${getAiName()}が聞いています`,'');
    }
    return;
  }
  if(requireClassified)acceptNewTurn();
  const {text:english,recordingText}=conversationReply(response.english);
  if(revision===null)showConversation(clean,english,response.scene);
  // A speculative TTS is still an active turn: keep manual reply disabled,
  // while allowing the microphone/VAD to detect a continuation.
  processing=revision!==null;
  setBusy(revision!==null);
  if(typeof syncBgmDucking==='function')syncBgmDucking();
  const {topic,interaction}=response;
  const classifiedRoute=topic && interaction ? `combined:${topic}:${interaction}`
    : topic || (interaction ? `interaction:${interaction}` : 'generic');
  const sequence=startReplySequence(response,clean,classifiedRoute);
  if(sequence)await playReplySequence(sequence,{revision,first:true});
  else await speakConversationReply(english,recordingText,clean,response.scene,{
    revision,temperatureDirection:response.temperatureDirection,classifiedRoute
  });
  // Do not complete the tutorial here: the speculative playback commit resets
  // turnRevisions, so isLiveTurn(revision) is no longer true after playback.
}

async function releaseMicrophoneForEmmaVoice() {
  if(!mic) return false;
  const activeMic=mic;
  mic=null;
  try {
    await activeMic.stop();
  } catch(error) {
    console.warn('Microphone release before TTS failed.',error);
  }

  // Chrome on Android can keep the communication audio route briefly after
  // getUserMedia is released. Give the platform one short turn to restore the
  // normal media route before starting Emma's playback.
  await new Promise(resolve=>setTimeout(resolve,180));
  return true;
}

async function restoreMicrophoneAfterEmmaVoice() {
  if(!running || mic) return;
  const epoch=conversationEpoch;
  micRestartAttempts++;
  updateMicContinuityStatus();
  try {
    await startMoonshineCapture();
    if(epoch!==conversationEpoch||!running)return;
    const restored=mic;
    restored?.resetDetector?.();
    await restored?.ensureActive?.();
  } catch(error) {
    if(epoch!==conversationEpoch||!running)return;
    micRestartFailures++;
    lastMicRestartError=`${error?.name||'Error'} (visibility=${document.visibilityState})`;
    finishHiddenCaptureObservation('restart-failed');
    updateMicContinuityStatus();
    console.error('Microphone restart after TTS failed.',error);
    setState('error','マイクの再開に失敗しました',friendlyError(error));
    throw error;
  }
}

function preferredSentenceCount(settingKey) {
  return appLocal.getItem(settingKey)==='1' ? 1 : 3;
}

function preferredConversationReplyMode() {
  const mode=appLocal.getItem(STORAGE.conversationSentenceCount);
  return mode==='1' || mode==='continuous' ? mode : '3';
}

function startReplySequence(response,parentText,classifiedRoute) {
  if(!running || tutorialStep!==null)return null;
  cancelReplySequence();
  const {text:english,recordingText}=conversationReply(response.english);
  const repeat=getTtsSignature()===A3_RECORDING && preferredConversationReplyMode()==='continuous';
  const replies=repeat ? continuousReplies(response) : [{english,recordingText,scene:response.scene}];
  replySequence={
    replies,repeat,parentText,classifiedRoute,temperatureDirection:response.temperatureDirection,index:replies.length-1,
    historyTurnId:repeat ? crypto.randomUUID() : null,historyContinuation:false,
    timer:null,ready:false,pendingSpeech:false,completedWhileListening:false,attempt:0,entry:null
  };
  return replySequence;
}

function cancelReplySequence() {
  if(!replySequence)return;
  clearTimeout(replySequence.timer);
  replySequence=null;
}

function supportsReplyInterruption() {
  // Half-duplex: never listen for voice while English is playing.
  // Parent speech is heard cleanly during inter-clip silence or after tapping "Stop English & listen".
  return false;
}

function holdReplyForSpeech() {
  const sequence=replySequence;
  const reservation=playbackReservation;
  if(!sequence || (!sequence.ready && !reservation?.interruptible)){
    cancelReplySequence();
    return;
  }
  if(sequence.pendingSpeech)return;
  sequence.ready=true;
  clearTimeout(sequence.timer);
  sequence.pendingSpeech=true;
  if(!reservation?.interruptible){
    sequence.attempt++;
    return;
  }
  reservation.ducked=true;
  reservation.duck?.(true);
}

function advanceReplySequence(sequence) {
  sequence.index=(sequence.index+1)%sequence.replies.length;
  sequence.historyContinuation=true;
  sequence.entry=null;
}

function resumeReplySequence({skipCompleted=false}={}) {
  const sequence=replySequence;
  if(!sequence?.pendingSpeech)return false;
  sequence.pendingSpeech=false;
  if(skipCompleted && sequence.completedWhileListening){
    if(!sequence.repeat){cancelReplySequence();return true;}
    advanceReplySequence(sequence);
  }
  sequence.completedWhileListening=false;
  queueReplySequence(sequence,true);
  return true;
}

function resumeDiscardedReplySpeech() {
  const reservation=playbackReservation;
  if(replySequence?.pendingSpeech && reservation?.interruptible && reservation.ducked && (activeAudioSource || reservation.pendingDecode)){
    // VAD rejected the tentative activity before sending it to recognition.
    // The original clip still owns playback, so lift the temporary duck.
    replySequence.pendingSpeech=false;
    reservation.ducked=false;
    reservation.duck?.(false);
    setState('speaking','AIが話しています','赤ちゃんへ英語で話しかけています。');
    return true;
  }
  interruptReplyPlayback();
  resumeReplySequence({skipCompleted:true});
  return false;
}

function interruptReplyPlayback() {
  const reservation=playbackReservation;
  if(!reservation?.interruptible)return false;
  stopReplyPlayback(reservation);
  return true;
}

function stopReplyPlayback(reservation) {
  if(replySequence)replySequence.attempt++;
  reservation.interrupted=true;
  const queue=audioQueues.get(reservation.requestId);
  audioQueues.delete(reservation.requestId);
  const source=activeAudioSource;
  activeAudioSource=null;
  if(source){
    try{
      source.stop();
      mic?.shortenPlaybackGate?.(source);
    }catch{}
  }
  speaking=false;
  playbackReservation=null;
  queue?.resolve?.();
  setBusy(processing);
  // VAD already holds the beginning of any detected parent utterance.
}

function queueReplySequence(sequence,played,retry=0) {
  if(replySequence!==sequence || sequence.pendingSpeech)return;
  if(!played || !running || !mic){
    cancelReplySequence();
    return;
  }
  sequence.ready=true;
  if(retry===0 && sequence.repeat && !speaking && !playbackReservation && !processing){
    setState('listening',`${getAiName()}が聞いています`,'');
  }
  const ticket=sequence.attempt;
  const epoch=typeof conversationEpoch==='number'?conversationEpoch:0;
  clearTimeout(sequence.timer);
  sequence.timer=setTimeout(()=>{
    if(replySequence!==sequence || sequence.attempt!==ticket || sequence.pendingSpeech)return;
    if(typeof conversationEpoch==='number' && conversationEpoch!==epoch)return;
    // Silence can end just before the timer, while Silero is still collecting
    // the 160 ms needed for speech-start. Don't commit another three sentences.
    const onset=mic?.hasSpeechCandidate?.();
    if((processing || onset) && !speaking && !playbackReservation && mic && !preparingConversation && retry<10){
      queueReplySequence(sequence,true,retry+1);
      return;
    }
    if(!mic || preparingConversation || processing || speaking || playbackReservation || onset){
      cancelReplySequence();
      return;
    }
    void playReplySequence(sequence);
  },retry===0 ? CONTINUOUS_REPLY_GAP_MS : 250);
}

async function playReplySequence(sequence,{revision=null,first=false}={}) {
  const ticket=++sequence.attempt;
  const isCurrent=()=>replySequence===sequence && sequence.attempt===ticket;
  const {replies,parentText,temperatureDirection}=sequence;
  const {english,recordingText=english,scene}=replies[sequence.index];
  const interruptible=supportsReplyInterruption();
  if(!first && (!running || !mic)){
    cancelReplySequence();
    return;
  }
  if(!sequence.entry){
    const heard=sequence.historyContinuation ? '' : parentText;
    sequence.entry=createHistoryEntry(sessionId,heard,english,scene);
    if(sequence.historyTurnId)sequence.entry.turnId=sequence.historyTurnId;
    if(heard && sequence.classifiedRoute)sequence.entry.classifiedRoute=sequence.classifiedRoute;
  }
  try{
    const completed=await speakConversationReply(english,recordingText,parentText,scene,{
      entry:sequence.entry,temperatureDirection,revision,interruptible,isCurrent
    });
    if(!isCurrent())return;
    if(sequence.pendingSpeech){
      sequence.completedWhileListening=completed;
      return;
    }
    if(!sequence.repeat){cancelReplySequence();return;}
    if(completed)advanceReplySequence(sequence);
    queueReplySequence(sequence,completed);
  }catch(error){
    if(!isCurrent())return;
    cancelReplySequence();
    if(first)throw error;
    console.error('Emma conversation reply failed',error);
    setState('error','AIの声でエラーが発生しました',friendlyError(error));
  }
}

function conversationReply(responseText) {
  const recordingText=stripAiSpeakerLabel(responseText);
  const shorten=getTtsSignature()===A3_RECORDING && preferredConversationReplyMode()==='1';
  return {text:shorten ? singleSentenceReply(recordingText) : recordingText,recordingText};
}

function speakConversationReply(text,recordingText,parentText,scene,options) {
  const entry=options?.entry ?? createHistoryEntry(sessionId,parentText,text,scene);
  if(parentText && options?.classifiedRoute)entry.classifiedRoute=options.classifiedRoute;
  if(recordingText!==text)entry.recordingText=recordingText;
  if(['hot','cold'].includes(options?.temperatureDirection))entry.temperatureDirection=options.temperatureDirection;
  return speakResponse(text,{...options,entry,recordingText});
}

async function speakResponse(text,{entry=null,revision=null,temperatureDirection=null,recordingText=text,historyReplay=false,isCurrent=null,interruptible=false}={}) {
  const epoch=conversationEpoch;
  const speculative=revision!==null || isCurrent!==null;
  if(playbackReservation||speaking)return false;
  const reservation={epoch};
  let finishPlayback;
  reservation.finished=new Promise(resolve=>{finishPlayback=resolve;});
  if(!speculative){playbackReservation=reservation;setBusy(processing);}
  try{
  visualCue.preload(text,{recordingText,temperatureDirection});
  if (!ttsWorker || !ttsInfoCache || ttsWorkerSignature !== getTtsSignature()) await initVoice();
  if(epoch!==conversationEpoch || (isCurrent && !isCurrent()))return;
  if(interruptible && !supportsReplyInterruption())return false;
  // Honor a developer's audio-route opt-out on the next reply. BGM needs a live reference.
  if(running && mic)persistentMicSession=canPlayConversationBgm()||persistentMicrophoneEnabled(appLocal);
  const keepMic=persistentMicSession || interruptible;
  const shouldReleaseMic=shouldReleaseMicrophoneForReply({running,hasMicrophone:Boolean(mic),persistent:keepMic});
  if(running && mic)lastReplyMicMode=shouldReleaseMic?'restart':'persistent';
  updateMicContinuityStatus();
  let micReleased=false;
  let startedPlayback=false;
  // After committing playback, the original turn revision has been reset.
  // Only a session change can invalidate the playing reply and its cleanup.
  const valid=()=>startedPlayback ? epoch===conversationEpoch :
    isLiveTurn(revision,epoch) && (!isCurrent || isCurrent());
  if(!speculative && shouldReleaseMic){
    setState('thinking','AIが話す準備をしています','マイクを一時停止してスピーカー音量へ切り替えています。');
    await releaseMicrophoneForEmmaVoice();
    micReleased=true;
  }
  if(!valid())return;
  if(!speculative){
    speaking=true;startedPlayback=true;
    recordHiddenPipelineEvent('reply-start');
  }
  const requestId=++requestSeq;
  reservation.requestId=requestId;
  const cacheKey=audioCacheKey(text,recordingText,historyReplay);
  const ttsRequestStartedAt=diagnosticNow();
  audioQueues.set(requestId,{
    items:new Map(),next:0,total:0,playing:false,generationDone:false,
    resolve:null,reject:null,generationResolve:null,generationReject:null,
    deferPlayback:speculative,revision,isCurrent,entry,started:false,text,recordingText,cacheKey,generated:[],temperatureDirection,
    ttsRequestStartedAt,firstChunkRecorded:false,firstAudioRecorded:false
  });
  const queue=audioQueues.get(requestId);
  const done=new Promise((resolve,reject)=>{queue.resolve=resolve;queue.reject=reject;});
  const generationReady=new Promise((resolve,reject)=>{queue.generationResolve=resolve;queue.generationReject=reject;});
  // Avoid unhandled rejections for whichever completion promise is unused.
  generationReady.catch(()=>{});
  done.catch(()=>{});
  setState(speculative?'thinking':'speaking',speculative?'英語の声を準備しています':'AIが話しています',
    speculative?'続きのことばがあれば、そのまま話してください。':'');
  try{
    const cached=preparedAudio.get(cacheKey);
    if(cached){
      cached.blobs.forEach((blob,index)=>queue.items.set(index,blob));
      queue.playbackDurationMs=cached.playbackDurationMs;
      queue.total=cached.blobs.length;queue.generationDone=true;
      queue.generationResolve?.();
      pumpAudio(requestId);
    }else {
      const worker=ttsWorker;
      if(!worker)throw Error('音声の準備が中断されました。');
      queue.worker=worker;
      try{worker.postMessage({type:'speak',requestId,text:recordingText,nameHints:[],
        excerptText:recordingText===text ? undefined : text,historyReplay});}
      catch(error){failVoiceWorker(worker,error);throw error;}
    }
    if(speculative){
      await generationReady;
      if(!audioQueues.has(requestId))await done;
      if(!valid()||playbackReservation||speaking)return;
      if(interruptible && !supportsReplyInterruption())return false;
      reservation.interruptible=interruptible;
      playbackReservation=reservation;setBusy(processing);
      // The microphone stays live throughout ASR, Semantic and TTS preparation.
      if(shouldReleaseMic){
        await releaseMicrophoneForEmmaVoice();
        micReleased=true;
      }
      if(!valid())return;
      // This candidate is now committed to playback. The next capture is a
      // new turn, not a continuation of words we have already answered.
      if(revision!==null){
        speculativeEngineSnapshot=null;
        turnRevisions.reset();
        queue.revision=null;
      }
      processing=false;
      setBusy(false);
      if(typeof syncBgmDucking==='function')syncBgmDucking();
      speaking=true;
      startedPlayback=true;
      recordHiddenPipelineEvent('reply-start');
      queue.deferPlayback=false;
      if(entry)showConversation(entry.japaneseText,text,entry.topic);
      setState('speaking','AIが話しています','');
      pumpAudio(requestId);
    }
    await done;
    if(reservation.interrupted)return false;
    // Complete step 3 only after Emma's recorded audio actually finished.
    // A speculative turn's revision is intentionally reset when playback
    // commits, so the caller cannot reliably pass isLiveTurn(revision) here.
    // Epoch + decoded-playback checks prevent stop/cancel/empty audio from
    // incorrectly marking the tutorial complete.
    if(epoch===conversationEpoch && startedPlayback && queue.next>0 &&
       tutorialStep===2 && tutorialUserSpoke) finishTutorial();
    lastTtsTotalMillis=Math.round(diagnosticNow()-ttsRequestStartedAt);
    updateWebTimingDiagnostics();
  }catch(error){
    if(!valid())return;
    console.error('Emma TTS playback failed',error);
    setState('error','AIの声でエラーが発生しました',friendlyError(error));
    throw error;
  }finally{
    if(epoch===conversationEpoch && startedPlayback && !reservation.interrupted){
      // Reset the gated detector after ordinary replies. During interruptible
      // replies it may already contain the beginning of the next turn.
      if(!interruptible && keepMic && !micReleased)mic?.resetDetector?.();
      speaking=false;
      if(persistentMicSession && document.visibilityState==='hidden' && queue.next>0){
        hiddenReplies++;
        recordHiddenPipelineEvent('reply-complete');
      }
    }
    audioQueues.delete(requestId);
    if(micReleased && running && epoch===conversationEpoch){
      try{await restoreMicrophoneAfterEmmaVoice();}
      catch(error){
        if(epoch===conversationEpoch&&running){
          console.error('Microphone restore failed after Emma voice.',error);
          const stopEpoch=conversationEpoch+1;
          await stopEmma();
          if(conversationEpoch===stopEpoch)setState('error','マイクの再開に失敗しました','「呼びかけを始める」を押して再開してください。');
        }
      }
    }
  }
  if(foregroundMicCheckPending&&running&&epoch===conversationEpoch){
    // The foreground check intentionally refuses to run during playback.
    // Release only this reply's reservation before awaiting capture recovery.
    if(playbackReservation===reservation){
      playbackReservation=null;
      setBusy(processing);
    }
    await checkForegroundMicrophone();
    if(!valid())return;
    // A new turn may have started while capture was being checked.
    if(playbackReservation||speaking||processing||requestSeq!==requestId)
      return startedPlayback && queue.next>0;
  }
  if(!valid())return;
  if(reservation.ducked)return startedPlayback && queue.next>0;
  if(running)setState('listening',`${getAiName()}が聞いています`,
    languageUI.language==='ja'?'いつもどおり日本語で赤ちゃんへ話しかけてください。':
      '選択した言語で赤ちゃんに話しかけてください。');
  else setState('idle','Emmaはおやすみ中','大きな「呼びかけを始める」から会話を再開できます。');
  return startedPlayback && queue.next>0;
  }finally{
    finishPlayback();
    if(playbackReservation===reservation){
      playbackReservation=null;
      if(epoch===conversationEpoch){setBusy(processing);if(foregroundMicCheckPending)void checkForegroundMicrophone();}
    }
  }
}

function enqueueAudio(m) {
  const q=audioQueues.get(m.requestId);
  if(!q)return;
  if(!q.firstChunkRecorded){
    q.firstChunkRecorded=true;
    lastTtsFirstChunkMillis=Math.round(diagnosticNow()-q.ttsRequestStartedAt);
    updateWebTimingDiagnostics();
  }
  q.playbackDurationMs=m.playbackDurationMs;
  q.items.set(m.index,m.blob);
  q.generated[m.index]=m.blob;
  q.total=Math.max(q.total,m.index+1);
  pumpAudio(m.requestId);
}

async function pumpAudio(requestId) {
  const q=audioQueues.get(requestId);
  if(!q||q.playing||q.deferPlayback)return;
  const blob=q.items.get(q.next);
  if(!blob){
    if(q.generationDone&&q.next>=q.total){
      q.resolve?.();
      audioQueues.delete(requestId);
    }
    return;
  }
  q.playing=true;
  q.items.delete(q.next);
  try {
    await playBlob(blob,requestId);
    if(!audioQueues.has(requestId))return;
    q.next++;
    q.playing=false;
    pumpAudio(requestId);
  } catch(error) {
    console.error('Emma audio playback failed',error);
    q.playing=false;
    q.reject?.(new Error(`音声再生に失敗しました: ${error?.message || error}`));
  }
}

function conversationBgmEnabled() {
  try {return appLocal.getItem(STORAGE.conversationBgm)!=='false';}
  catch {return false;}
}

function preferredConversationBgmMode() {
  try {
    const choice=appLocal.getItem(STORAGE.conversationBgmMode);
    if(choice==='speex'||choice==='media'||choice==='native'||choice==='aec3')return choice;
  } catch {}
  return 'speex';
}

function selectedConversationBgmSong() {
  if($('conversationBgmSongMode').value!=='selected')return null;
  const index=emmaBgmTracks.findIndex(track=>track.file===$('conversationBgmSong').value);
  return index<0?null:index;
}

function saveConversationBgmSong() {
  const selecting=$('conversationBgmSongMode').value==='selected';
  $('conversationBgmSongChoice').classList.toggle('hidden',!selecting);
  try {appLocal.setItem(STORAGE.conversationBgmSong,selecting?$('conversationBgmSong').value:'');} catch {}
  stopBgmPreview();
}

function bindVolumeControl(id,storageKey,defaultVolume,applyVolume) {
  const slider=$(id);
  if(!slider)return;
  const track=$(id+'Track');
  const thumb=$(id+'Thumb');
  const output=$(id+'Value');
  const min=Number(slider.min);
  const max=Number(slider.max);
  const span=max-min;
  const clamp=percent=>Math.max(min,Math.min(max,percent));
  const update=()=>{
    const percent=slider.valueAsNumber;
    const label=`${percent}%`;
    output.value=label;
    slider.setAttribute('aria-valuetext',label);
    track.style.setProperty('--volume-position',`${100*(percent-min)/span}%`);
    applyVolume(percent/100);
  };
  let drag;
  slider.addEventListener('input',update);
  slider.addEventListener('change',()=>{
    try {appLocal.setItem(storageKey,slider.value);} catch {}
  });
  thumb.addEventListener('pointerdown',event=>{
    if(drag||!event.isPrimary||event.button!==0)return;
    const width=track.getBoundingClientRect().width;
    if(!width)return;
    thumb.setPointerCapture(event.pointerId);
    drag={id:event.pointerId,x:event.clientX,width,start:slider.valueAsNumber,moved:false};
    slider.focus({preventScroll:true});
  });
  thumb.addEventListener('pointermove',event=>{
    if(drag?.id!==event.pointerId)return;
    const delta=event.clientX-drag.x;
    if(!drag.moved&&Math.abs(delta)<4)return;
    drag.moved=true;
    const before=slider.valueAsNumber;
    const percent=Math.round(drag.start+span*delta/drag.width);
    slider.valueAsNumber=clamp(percent);
    if(slider.valueAsNumber!==before)slider.dispatchEvent(new Event('input',{bubbles:true}));
  });
  const finishDrag=event=>{
    if(drag?.id!==event.pointerId)return;
    const changed=slider.valueAsNumber!==drag.start;
    drag=null;
    if(changed)slider.dispatchEvent(new Event('change',{bubbles:true}));
  };
  for(const type of ['pointerup','pointercancel','lostpointercapture'])thumb.addEventListener(type,finishDrag);
  let saved;
  try {saved=appLocal.getItem(storageKey);} catch {}
  const percent=saved==null?NaN:Number(saved);
  slider.value=String(clamp(Number.isFinite(percent)?percent:defaultVolume*100));
  update();
}

function updateConversationBgmSetting() {
  const control=$('conversationBgmEnabled');
  if(!control)return;
  control.checked=conversationBgmEnabled();
  $('conversationBgmMode').value=preferredConversationBgmMode();
  let savedSong;
  try {savedSong=appLocal.getItem(STORAGE.conversationBgmSong);} catch {}
  const song=emmaBgmTracks.find(track=>track.file===savedSong);
  $('conversationBgmSongMode').value=song?'selected':'random';
  $('conversationBgmSong').value=(song??emmaBgmTracks[0]).file;
  $('conversationBgmSongChoice').classList.toggle('hidden',!song);
  const japanese=languageUI.language==='ja';
  $('conversationBgmSettings').classList.toggle('hidden',!japanese);
  $('developerConversationBgm').classList.toggle('hidden',!japanese);
  if(!japanese)stopBgmPreview();
}

function toggleBgmPreview() {
  if(running||preparingConversation||speaking||processing||playbackReservation)return;
  if(bgmPreview.context){
    stopBgmPreview();
    return;
  }
  try {
    unlockPlaybackAudioFromGesture();
    bgmPreview.start(audioContext,{song:selectedConversationBgmSong(),loop:false,onEnded:()=>stopBgmPreview()});
    $('bgmPreviewButton').textContent='試聴を止める';
    $('bgmPreviewStatus').textContent='';
  } catch(error) {
    recordRuntimeDiagnosticEvent('background-music-preview-unavailable',error);
    stopBgmPreview('曲を再生できませんでした。');
  }
}

function stopBgmPreview(message='') {
  bgmPreview.stop();
  const button=$('bgmPreviewButton');
  if(!button)return;
  button.textContent='試聴する';
  $('bgmPreviewStatus').textContent=message;
}

function refreshConversationBgmStatus(text='') {
  const status=$('conversationBgmStatus');
  if(!status)return;
  status.textContent=text;
  status.classList.toggle('hidden',!text);
}

function canPlayConversationBgm() {
  if(!conversationBgmRequested||bgmPlaybackUnavailable||echoEngineUnavailable||!mic)return false;
  if(conversationBgmMode==='speex')return Boolean(mic.speexReady && mic.bgmReference && mic.node===mic.bgmReference);
  if(conversationBgmMode==='media'||conversationBgmMode==='aec3')return Boolean(mic.bgmReference && mic.node===mic.bgmReference && (conversationBgmMode!=='aec3'||mic.aec3Ready));
  const echoCancellation=mic.stream?.getAudioTracks()[0]?.getSettings().echoCancellation;
  return echoCancellation===true||echoCancellation==='all';
}

function syncBgmDucking() {
  // Never gate on !speaking: during English playback interruption speaking is already true.
  const autoRespond=typeof ui!=='undefined' ? ui.autoRespond?.checked!==false : true;
  const continuing=typeof turnRevisions!=='undefined' && Boolean(turnRevisions?.continuing);
  const shouldDuck=Boolean(running && canPlayConversationBgm() && (bgmSpeechActive || (autoRespond && (processing || continuing))));
  if(Boolean(conversationBgm.ducked)!==shouldDuck){
    conversationBgm.setDucked(shouldDuck);
    if(typeof audioDiagnostics!=='undefined')audioDiagnostics.event(shouldDuck?'bgm-duck':'bgm-unduck',{gain:conversationBgm.outputVolume?.()??null});
  }
}

function startConversationBgm() {
  if(!running||preparingConversation||!conversationBgmRequested||bgmPlaybackUnavailable||echoEngineUnavailable||
      audioContext?.state!=='running')return;
  if(!canPlayConversationBgm()){
    conversationBgm.stop();
    refreshConversationBgmStatus('この端末ではエコーキャンセルを確認できなかったため、音楽を止めています。');
    return;
  }
  try {
    // BGM keeps the same source and volume as Emma's reply starts and ends.
    conversationBgm.start(audioContext,{song:conversationBgmSong,loop:true,reference:mic.bgmReference??null});
    syncBgmDucking();
    refreshConversationBgmStatus();
  } catch(error) {
    conversationBgm.stop();
    bgmPlaybackUnavailable=true;
    recordRuntimeDiagnosticEvent('background-music-unavailable',error);
    refreshConversationBgmStatus('音楽を再生できませんでした。話しかけることはできます。');
  }
}

function stopConversationBgm() {
  conversationBgmRequested=false;
  bgmPlaybackUnavailable=false;
  echoEngineUnavailable=false;
  bgmSpeechActive=false;
  conversationBgm.stop();
  refreshConversationBgmStatus();
}

// The microphone health check deliberately waits for playback to finish.
// A suspended buffer source cannot reach onended until its context resumes.
// Resume the original clock without starting a second clip or acquiring a mic.
function checkPlaybackContinuity(trigger) {
  const ctx=audioContext;
  const reservation=playbackReservation;
  if(!ctx||(!running&&!reservation))return;
  const visibility=document.visibilityState;
  const clip=reservation?.clip;
  const elapsedMs=clip ? Date.now()-clip.startedAt : null;
  audioDiagnostics.event('playback-state',{trigger,visibility,state:ctx.state,
    playing:Boolean(activeAudioSource),elapsedMs});
  if(reservation && reservation.resumePhase!==visibility)reservation.resumePhase=null;
  if(trigger==='freeze'||!reservation||reservation.interrupted||!speaking||
     (!activeAudioSource&&!audioUnlockWaiters.length)||
     !['suspended','interrupted'].includes(ctx.state))return;
  // One attempt per visibility phase. Avoid fighting a persistent system
  // interruption. The existing tap-to-unlock path remains available.
  if(reservation.resumePhase===visibility)return;
  reservation.resumePhase=visibility;
  audioDiagnostics.event('playback-resume',{trigger,visibility,state:ctx.state});
  resumePlaybackAudio(ctx);
}

function ensureAudioContextCreated() {
  if(!audioContext||audioContext.state==='closed') {
    const ctx=new AudioContext({latencyHint:'interactive'});
    audioContext=ctx;
    ctx.addEventListener?.('statechange',()=>{
      if(ctx!==audioContext)return;
      if(ctx.state==='running') markAudioUnlocked();
      else {
        audioUnlocked=false;
        updateAudioUnlockUi();
      }
      checkPlaybackContinuity('statechange');
    });
  }
  if(audioContext.state==='running') markAudioUnlocked();
  return audioContext;
}

function markAudioUnlocked() {
  audioUnlocked=true;
  updateAudioUnlockUi();
  while(audioUnlockWaiters.length) audioUnlockWaiters.shift()?.();
  startConversationBgm();
}

function updateAudioUnlockUi() {
  ui.enableAudioButton?.classList.toggle('hidden',audioUnlocked);
  if(running&&!preparingConversation&&canPlayConversationBgm()&&!audioUnlocked){
    refreshConversationBgmStatus('音楽を流すには、画面を一度タップしてください。');
  }
}

function unlockPlaybackAudioFromGesture() {
  resumePlaybackAudio(ensureAudioContextCreated());
}

function resumePlaybackAudio(ctx) {
  const finish=()=>{
    if(ctx!==audioContext)return;
    if(ctx.state==='running') markAudioUnlocked();
    else updateAudioUnlockUi();
  };
  try {
    const resumed=ctx.state!=='running' ? ctx.resume() : Promise.resolve();
    Promise.resolve(resumed).then(finish).catch(error=>{
      console.warn('AudioContext resume failed.',error);
      updateAudioUnlockUi();
    });
  } catch(error) {
    console.warn('AudioContext unlock failed.',error);
    updateAudioUnlockUi();
  }
}

async function waitForPlaybackAudio() {
  const ctx=ensureAudioContextCreated();
  if(ctx.state==='running'){
    markAudioUnlocked();
    return;
  }

  audioUnlocked=false;
  updateAudioUnlockUi();
  setState('speaking','AIの声を再開してください','画面を一度タップすると音声を再開します。',{notice:true});
  const ready=new Promise(resolve=>audioUnlockWaiters.push(resolve));
  resumePlaybackAudio(ctx);
  await ready;
}

async function playBlob(blob,requestId) {
  if(!audioQueues.has(requestId))return;
  await waitForPlaybackAudio();
  if(!audioQueues.has(requestId))return;
  const decodeReservation=playbackReservation?.requestId===requestId ? playbackReservation : null;
  let decoded;
  if(decodeReservation)decodeReservation.pendingDecode=true;
  try{
    const buffer=await blob.arrayBuffer();
    decoded=await audioContext.decodeAudioData(buffer.slice(0));
  }finally{
    if(decodeReservation)decodeReservation.pendingDecode=false;
  }
  if(!audioQueues.has(requestId))return;
  if(audioContext.state!=='running')await waitForPlaybackAudio();
  if(!audioQueues.has(requestId))return;
  const prerecorded=blob.type==='audio/mp4';
  const playbackBuffer=prerecorded ? decoded : trimAudioSilence(decoded);
  const q=audioQueues.get(requestId);
  const durationMs=q?.playbackDurationMs;
  if(durationMs!==undefined && (!Number.isInteger(durationMs) || durationMs<=0 ||
     durationMs>=playbackBuffer.duration*1000))
    throw Error('音声の再生範囲を確認できません。');
  const source=audioContext.createBufferSource();
  activeAudioSource=source;
  source.buffer=playbackBuffer;
  const gainNode=audioContext.createGain();
  gainNode.channelInterpretation='speakers';
  const outputGain=prerecorded ? 1 : calculatePlaybackGain(playbackBuffer);
  const reservation=playbackReservation;
  const initialGain=(reservation?.interruptible && reservation.requestId===requestId && reservation.ducked)
    ? outputGain*CONTINUOUS_DUCK_GAIN : outputGain;
  gainNode.gain.value=initialGain;
  if(reservation?.interruptible && reservation.requestId===requestId){
    const gain=gainNode.gain;
    const quietGain=outputGain*CONTINUOUS_DUCK_GAIN;
    let ramp={from:initialGain,to:initialGain,start:0,end:0};
    const currentGainAt=now=>{
      if(ramp.end>ramp.start && now<ramp.end){
        const p=Math.max(0,Math.min(1,(now-ramp.start)/(ramp.end-ramp.start)));
        return ramp.from+(ramp.to-ramp.from)*p;
      }
      return ramp.to;
    };
    reservation.duck=ducked=>{
      const now=audioContext.currentTime;
      const current=currentGainAt(now);
      const target=ducked ? quietGain : outputGain;
      const seconds=ducked ? CONTINUOUS_DUCK_SECONDS : CONTINUOUS_RESTORE_SECONDS;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(current,now);
      gain.linearRampToValueAtTime(target,now+seconds);
      ramp={from:current,to:target,start:now,end:now+seconds};
      if(typeof audioDiagnostics!=='undefined')
        audioDiagnostics.event(ducked ? 'reply-duck' : 'reply-unduck',{gain:Number(target.toFixed(4)),current:Number(current.toFixed(4))});
    };
  }
  const analyser=audioContext.createAnalyser();
  analyser.fftSize=256;
  source.connect(gainNode).connect(analyser).connect(audioContext.destination);
  // The WASM canceller receives the same Emma playback signal as the speaker, alongside BGM.
  if((mic?.aec3Ready || mic?.speexReady) && mic.bgmReference && mic.context===audioContext)
    gainNode.connect(mic.bgmReference,0,1);
  const data=new Uint8Array(analyser.frequencyBinCount);
  let raf;
  const animate=()=>{
    analyser.getByteTimeDomainData(data);
    let sum=0;
    for(const x of data){const v=(x-128)/128;sum+=v*v;}
    const rms=Math.sqrt(sum/data.length);
    avatarMouthLevel=rms<0.025 ? 'small' : rms<0.075 ? 'medium' : 'large';
    renderAvatarFrame();
    raf=requestAnimationFrame(animate);
  };
  const ended=new Promise(resolve=>source.onended=resolve);
  const playbackClock=()=>typeof audioDiagnostics!=='undefined'?audioDiagnostics.nowMs():performance.now();
  const historyEntry=typeof playbackHistory!=='undefined' && q?.text
    ? playbackHistory.recordStart(q.text,playbackClock()) : null;
  const capture=mic;
  const clipSeconds=durationMs===undefined ? playbackBuffer.duration : durationMs/1000;
  // The audio render clock keeps running while the UI is busy. Use the same
  // start instant for the buffer source and the half-duplex input boundary.
  const startAt=capture?.schedulePlaybackGate?.(source,clipSeconds);
  try{
    if(durationMs!==undefined)source.start(startAt ?? 0,0,clipSeconds);
    else if(startAt!==undefined)source.start(startAt);
    else source.start();
  }catch(error){
    capture?.shortenPlaybackGate?.(source);
    if(historyEntry)playbackHistory.recordEnd(historyEntry,playbackClock());
    if(activeAudioSource===source)activeAudioSource=null;
    gainNode.disconnect?.();analyser.disconnect?.();
    throw error;
  }
  if(reservation?.requestId===requestId && q?.entry){
    reservation.canForceReply=true;
    setBusy(false);
  }
  if(reservation?.requestId===requestId && typeof audioDiagnostics!=='undefined'){
    reservation.clip={startedAt:Date.now()};
    audioDiagnostics.event('clip-start',{visibility:document.visibilityState,
      durationMs:Math.round(clipSeconds*1000),mode:q?.entry?'conversation':'manual'});
  }
  const cueToken=visualCue.begin(q?.text,{recordingText:q?.recordingText,temperatureDirection:q?.temperatureDirection});
  if(q && !q.firstAudioRecorded){
    q.firstAudioRecorded=true;
    lastTtsFirstAudioMillis=Math.round(diagnosticNow()-q.ttsRequestStartedAt);
    updateWebTimingDiagnostics();
  }
  if(q && !q.started){q.started=true;if(q.entry && historyEnabled(appLocal))history.append(q.entry).catch(error=>{ console.warn('履歴を保存できませんでした',error);$('historyWarning').textContent='履歴を保存できませんでした。端末の空き容量やブラウザ設定を確認してください。'; });}
  animate();
  // Only the speaking mouth stops here. The visual cue stays until the next parent utterance ends.
  try{await ended;}finally{
    if(reservation?.clip && typeof audioDiagnostics!=='undefined'){
      audioDiagnostics.event('clip-end',{visibility:document.visibilityState,
        elapsedMs:Date.now()-reservation.clip.startedAt,stopped:activeAudioSource!==source});
      reservation.clip=null;
    }
    if(historyEntry && typeof playbackHistory!=='undefined')playbackHistory.recordEnd(historyEntry,playbackClock());
    visualCue.end(cueToken);
    if(mic===capture && activeAudioSource===source)capture?.markPlaybackEnded?.();
    try{gainNode.disconnect?.();analyser.disconnect?.();}catch{}
  }
  cancelAnimationFrame(raf);
  if(activeAudioSource===source || !activeAudioSource){
    activeAudioSource=null;
    avatarMouthLevel='small';
    renderAvatarFrame();
  }
}

function avatarFrameName() {
  if(!running && avatarVisualState==='idle') return 'emma-face-sleep.svg';
  const blink=avatarBlinkFrame;
  if(avatarVisualState==='speaking'){
    if(blink==='half') return `emma-face-talk-${avatarMouthLevel}-half.svg`;
    if(blink==='closed') return `emma-face-talk-${avatarMouthLevel}-closed.svg`;
    return `emma-face-talk-${avatarMouthLevel}.svg`;
  }
  if(avatarVisualState==='understood') return 'emma-face-idle-closed.svg';
  if(blink==='half') return 'emma-face-idle-half.svg';
  if(blink==='closed') return 'emma-face-idle-closed.svg';
  return 'emma-face-idle-open.svg';
}
function renderAvatarFrame(){
  if(!ui.aiAvatarFace) return;
  const next=avatarFrameName();
  // An already open page can have older markup during a shell update.
  for(const face of [ui.aiAvatarFace,...document.querySelectorAll('.play-avatar .emma-face-frame')]){
    const frames=[...face.querySelectorAll('[data-avatar-frame]')];
    const selected=frames.some(frame=>frame.dataset.avatarFrame===next) ? next : 'emma-face-idle-open.svg';
    for(const frame of frames)frame.classList.toggle('hidden',frame.dataset.avatarFrame!==selected);
  }
}
function startAvatarBlinkLoop(){
  clearTimeout(avatarBlinkTimer);
  const schedule=()=>{
    avatarBlinkTimer=setTimeout(async()=>{
      avatarBlinkFrame='half'; renderAvatarFrame();
      await new Promise(r=>setTimeout(r,55));
      avatarBlinkFrame='closed'; renderAvatarFrame();
      await new Promise(r=>setTimeout(r,75));
      avatarBlinkFrame='half'; renderAvatarFrame();
      await new Promise(r=>setTimeout(r,55));
      avatarBlinkFrame='open'; renderAvatarFrame();
      schedule();
    },2800+Math.random()*2200);
  };
  renderAvatarFrame();
  schedule();
}

function tutorialTarget(){
  if(tutorialStep===0) return ui.avatar;
  if(tutorialStep===1) return ui.mainButton;
  return ui.manualReplyButton || ui.tutorialStatusTarget || ui.statusTitle;
}
function positionTutorialSpotlight(){
  if(tutorialStep===null || !ui.tutorialSpotlight) return;
  const target=tutorialTarget();
  if(!target) return;
  const r=target.getBoundingClientRect();
  const pad=tutorialStep===0 ? 8 : tutorialStep===1 ? 8 : 4;
  const left=Math.max(4,r.left-pad);
  const top=Math.max(4,r.top-pad);
  const right=Math.min(innerWidth-4,r.right+pad);
  const bottom=Math.min(innerHeight-4,r.bottom+pad);
  const width=Math.max(24,right-left);
  const height=Math.max(24,bottom-top);
  Object.assign(ui.tutorialSpotlight.style,{
    left:`${left}px`,
    top:`${top}px`,
    width:`${width}px`,
    height:`${height}px`
  });

  const card=ui.tutorialCard;
  if(!card) return;
  const cardHeight=card.getBoundingClientRect().height||180;
  const above=top;
  const below=innerHeight-bottom;
  let cardTop;
  if(above>=cardHeight+22) cardTop=top-cardHeight-16;
  else if(below>=cardHeight+22) cardTop=bottom+16;
  else cardTop=12;
  card.style.top=`${Math.max(12,Math.min(innerHeight-cardHeight-12,cardTop))}px`;
}
function scheduleTutorialSpotlightSync(){
  requestAnimationFrame(()=>requestAnimationFrame(positionTutorialSpotlight));
  setTimeout(positionTutorialSpotlight,80);
  setTimeout(positionTutorialSpotlight,220);
}

function renderTutorial(){
  const active=tutorialStep!==null;
  ui.tutorialOverlay?.classList.toggle('hidden',!active);
  ui.tutorialOverlay?.setAttribute('aria-hidden',String(!active));
  if(!active) return;
  const name='Emma';
  ui.tutorialStepLabel.textContent=`${tutorialStep+1} / 3`;
  ui.tutorialHint.classList.add('hidden');
  ui.tutorialPrimaryButton.classList.add('hidden');
  if(tutorialStep===0){
    ui.tutorialTitle.textContent=`${name}と会おう`;
    ui.tutorialBody.textContent=`まず${name}の自己紹介を聞きます。再生が終わると自動で次のステップに進みます。`;
    ui.tutorialPrimaryButton.textContent='自己紹介を聞く';
    ui.tutorialPrimaryButton.classList.remove('hidden');
  }else if(tutorialStep===1){
    ui.tutorialTitle.textContent='ここから呼びかけを始めます';
    ui.tutorialBody.textContent='画面下で光っている「呼びかけを始める」を実際に押してください。押すとマイクが始まり、呼びかけを開始します。';
    ui.tutorialHint.textContent='↓ 光っている本物のボタンを押す';
    ui.tutorialHint.classList.remove('hidden');
  }else{
    ui.tutorialTitle.textContent='実際に話しかけてみよう';
    ui.tutorialBody.textContent='普段どおり日本語で赤ちゃんへ話しかけてください。話し終わったら、必要に応じて光っている「今すぐAIが返事する」を押すと、その時点までの言葉をもとにAIが返事します。「自動で返事」がオンなら、押さなくても話し終わりを検出して自動で返事します。';
    ui.tutorialHint.textContent='Emmaの英語の返答が終わると自動的に完了します。';
    ui.tutorialHint.classList.remove('hidden');
  }
  if(tutorialStep===0) {
    tutorialTarget()?.scrollIntoView({block:'center',behavior:'auto'});
  }
  scheduleTutorialSpotlightSync();
}
function requestVoicePrefetch() {
  if (ttsWorker && ttsInfoCache) {
    const worker=ttsWorker;
    try{worker.postMessage({type:'prefetch'});}
    catch(error){failVoiceWorker(worker,error);}
  }
}

function startTutorial({replay=false}={}){
  blackScreen.close();
  tutorialStep=0;
  tutorialIntroPlayed=false;
  tutorialUserSpoke=false;
  if(replay) setState('idle','チュートリアル','使い方を3ステップで確認します。');
  renderTutorial();
  // Begin the background cache fill only after the tutorial is visible.
  void initVoice().then(requestVoicePrefetch).catch(error =>
    console.warn('背景音声の準備を後で再試行します', error));
}
function finishTutorial(){
  appLocal.setItem(STORAGE.tutorialDone,'true');
  tutorialStep=null;
  tutorialIntroPlayed=false;
  tutorialUserSpoke=false;
  renderTutorial();
}
function calculatePlaybackGain(buffer) {
  let peak=0;
  for(let channelIndex=0;channelIndex<buffer.numberOfChannels;channelIndex++){
    const channel=buffer.getChannelData(channelIndex);
    for(let i=0;i<channel.length;i++) peak=Math.max(peak,Math.abs(channel[i]));
  }
  if(!(peak>0)) return 1;
  return Math.max(1,Math.min(1.8,0.92/peak));
}

function trimAudioSilence(buffer) {
  const threshold=0.004;
  const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i));
  let start=0;
  let end=buffer.length;

  const peakAt=(index)=>{
    let peak=0;
    for(const channel of channels) peak=Math.max(peak,Math.abs(channel[index]||0));
    return peak;
  };

  while(start<end && peakAt(start)<threshold) start++;
  while(end>start && peakAt(end-1)<threshold) end--;

  const leadPad=Math.floor(buffer.sampleRate*0.015);
  const tailPad=Math.floor(buffer.sampleRate*0.045);
  start=Math.max(0,start-leadPad);
  end=Math.min(buffer.length,end+tailPad);

  if(start===0 && end===buffer.length) return buffer;
  if(end-start < Math.floor(buffer.sampleRate*0.08)) return buffer;

  const trimmed=audioContext.createBuffer(buffer.numberOfChannels,end-start,buffer.sampleRate);
  channels.forEach((channel,i)=>trimmed.copyToChannel(channel.subarray(start,end),i));
  return trimmed;
}

function setState(state,title,detail,{notice=false}={}) {
  if(state==='idle' && !running && title==='Emmaはおやすみ中' &&
     !ui.aiAvatarFace?.querySelector('[data-avatar-frame="emma-face-sleep.svg"]')){
    title='呼びかけを始められます';
  }
  title=languageUI?.translate(title)??title;detail=languageUI?.translate(detail)??detail;
  avatarVisualState=state;
  const cueVisible=ui.avatar.classList.contains('has-visual-cue');
  const backgroundVisible=ui.avatar.classList.contains('has-emma-background');
  ui.avatar.className=`avatar state-${state}`;
  if(cueVisible)ui.avatar.classList.add('has-visual-cue');
  if(backgroundVisible)ui.avatar.classList.add('has-emma-background');
  if(state==='error')visualCue.stop();
  renderAvatarFrame();
  ui.statusTitle.textContent=title;
  ui.statusDetail.textContent=detail;
  ui.homeScreen.dataset.session=running?'active':'stopped';
  // Keep the status inside Emma's existing name-badge location.
  // Only surface secondary detail when the user needs to act (errors /
  // audio unlock), never duplicate the spoken English in a second row.
  const needsNotice=state==='error'||notice;
  ui.statusDetail.classList.toggle('hidden',!needsNotice);
  ui.statusTitle.className=`status-chip status-${state}`;
  if(typeof syncManualReplyButton==='function') syncManualReplyButton();
  if(tutorialStep!==null) scheduleTutorialSpotlightSync();
}

function setBusy(value) {
  ui.busySpinner.classList.toggle('hidden',!value);
  if(typeof syncManualReplyButton==='function') syncManualReplyButton();
  else if(ui.manualReplyButton) ui.manualReplyButton.disabled=!canForceReply() || Boolean(value);
}

function showProgress(show,value=0,text='',detail='') {
  ui.progressWrap.classList.toggle('hidden',!show);
  ui.progressWrap.setAttribute('aria-hidden',String(!show));
  ui.progressBar.style.width=`${Math.max(0,Math.min(100,value))}%`;
  ui.progressText.textContent=(languageUI?.translate(text)??text)+detail;
}

function showOnboardingProgress(show,value=0,text='',detail='') {
  ui.onboardingProgress.classList.toggle('hidden',!show);
  ui.onboardingProgressBar.style.width=`${Math.max(0,Math.min(100,value))}%`;
  ui.onboardingProgressText.textContent=(languageUI?.translate(text)??text)+detail;
}

function showConversation(parentText,emmaText,route='generic') {
  // Do not render the parent's ASR transcript on the live home screen.
  // The original transcript is still consumed by Ruri and saved by history.
  // Preserve the most recent greeting and the most recent spoken reply
  // while Moonshine/Ruri process the next utterance. Only a genuine new
  // English response replaces the card, never an intermediate empty ASR turn.
  if(!emmaText)return;
  ui.conversation.classList.remove('hidden');
  ui.emmaBubble.classList.remove('hidden');
  ui.replyTopic.classList.remove('hidden');
  currentReplyRoute=route;
  ui.reply.textContent=emmaText;
  refreshReplyContext();
}

function onRuntimeError(message) {
  processing=false;
  speaking=false;
  setBusy(false);
  setState('error','処理中に問題が起きました',describeError(message,languageUI.language));
}

function friendlyError(error) {
  const msg=error?.message||String(error);
  if(error?.name==='NotAllowedError') return 'マイクを開始できませんでした。サイト設定でマイクを許可してください。Androidで他アプリのバブルやオーバーレイが表示されている場合は、閉じてから「呼びかけを始める」をもう一度押してください。';
  if(!window.isSecureContext) return 'マイクを使うにはHTTPSで開く必要があります。';
  const trimmed=String(msg||'').trim();
  if(/^[-+]?\d+(?:\s+[-+]?\d+)*$/.test(trimmed)) {
    const stageLabels={
      runtime:'実行エンジン起動',
      catalog:'モデル一覧取得',
      download:'モデル取得',
      'model-build':'モデル構築',
      ready:'準備完了後'
    };
    const stage=stageLabels[moonshineStage]||moonshineStage;
    return `Moonshineの${stage}でネイティブエラーが発生しました（内部アドレス: ${trimmed}）。`;
  }
  return describeError(trimmed,languageUI.language);
}

function tryRecoverHiddenMicrophone(probe) {
  if(!probe?.shouldAttemptRecovery() || !running || !persistentMicSession ||
     !persistentMicrophoneEnabled(appLocal,{explicit:true}) || speaking || processing ||
     preparingConversation || !workersReady || document.visibilityState!=='hidden' || !mic)return;
  const activeMic=mic,epoch=conversationEpoch;
  probe.markRecovery('requesting');
  const canApply=()=>running && conversationEpoch===epoch && mic===activeMic &&
    persistentMicSession && persistentMicrophoneEnabled(appLocal,{explicit:true}) &&
    document.visibilityState==='hidden' && !speaking && !processing && !preparingConversation;
  // Do not block Worklet message processing or repeatedly request permissions.
  Promise.resolve().then(()=>activeMic.reacquireInput({canApply})).then(result=>{
    if(hiddenCaptureProbe===probe){
      probe.markRecovery(result?.status||'failed',result?.errorName||'none');
      if(result?.status==='replaced-no-signal')startConversationBgm();
    }
  }).catch(()=>{
    if(hiddenCaptureProbe===probe)probe.markRecovery('failed','Error');
  });
}

function recordHiddenPipelineEvent(event) {
  if(document.visibilityState==='hidden')hiddenCaptureProbe?.event(event);
}

function finishHiddenCaptureObservation(reason) {
  if(!hiddenCaptureBaseline)return;
  if(hiddenCaptureBaseline.epoch!==conversationEpoch){
    hiddenCaptureBaseline=null;
    hiddenCaptureProbe=null;
    return;
  }
  const report=compareHiddenMicrophoneSnapshots(hiddenCaptureBaseline.stats,
    mic?.getDiagnostics?.(),Date.now()-hiddenCaptureBaseline.at);
  lastHiddenMicrophoneResult={
    ...(report||{seconds:Math.max(0,Math.round((Date.now()-hiddenCaptureBaseline.at)/1000)),
      frames:0,samples:0,live:false,contextState:'unavailable',inputContinued:false}),
    replies:hiddenReplies-hiddenCaptureBaseline.replies,reason
  };
  hiddenCaptureProbe?.setWorkerEnd(mic?.getVADDiagnostics?.());
  lastHiddenPipelineResult=hiddenCaptureProbe?.snapshot()||null;
  hiddenCaptureProbe=null;
  hiddenCaptureBaseline=null;
}

function updateMicContinuityStatus() {
  if(!ui.microphoneContinuityStatus) return;
  const t=key=>languageUI?.translate?.(key)||key;
  const enabled=persistentMicrophoneEnabled(appLocal);
  const lastMode=lastReplyMicMode==='unmeasured'?'not-yet-tested':lastReplyMicMode;
  const summary=` [actualReplyMode=${lastMode}; micRestarts=${micRestartAttempts}; failures=${micRestartFailures}`+
    (micRestartFailures?`; lastError=${lastMicRestartError}`:'')+']';
  if(!enabled && !(running && persistentMicSession)){
    ui.microphoneContinuityStatus.textContent=t('音楽がオフのときは返答ごとにマイクを再接続します。')+summary;
    return;
  }
  const report=lastHiddenMicrophoneResult;
  const pipeline=lastHiddenPipelineResult;
  const stages=pipeline?
    ` [levelFrames=${pipeline.aboveLevelFrames}/${pipeline.frames}; VAD=${pipeline.speechStarts}/${pipeline.utterances}; ASR=${pipeline.asrStarts}/${pipeline.asrCompletes}; repliesStarted=${pipeline.replyStarts}]`:'';
  if(report){
    ui.microphoneContinuityStatus.textContent=
      `${t('画面非表示')} ${report.seconds}s / ${t('入力フレーム増分')} +${report.frames} / ${t('マイク状態')} ${report.contextState} / ${t('ライブ音声トラック')} ${report.live?'yes':'no'} / ${t('非表示中の英語返答')} ${report.replies}`+
      (report.inputContinued?' — '+t('非表示中に音声入力フレームを確認。'):' — '+t('非表示中の入力継続を確認できませんでした。'))+
      (report.reason?` [end=${report.reason}]`:'')+stages+summary;
  }else if(hiddenCaptureBaseline){
    ui.microphoneContinuityStatus.textContent=t('画面非表示の計測中。戻ると結果を表示します。')+summary;
  }else{
    ui.microphoneContinuityStatus.textContent=
      t(running && persistentMicSession?'マイクの接続を維持しています。':'次の返答からマイクの接続を維持します。')+
      ' '+t('画面オフ後に戻ると、マイクの入力状態を表示します。')+summary;
  }
}

async function requestWakeLock() {
  if(!('wakeLock' in navigator)||document.visibilityState!=='visible'||!running||wakeLock&&!wakeLock.released)return;
  const epoch=conversationEpoch;
  try{
    const lock=await navigator.wakeLock.request('screen');
    if(epoch!==conversationEpoch||!running||document.visibilityState!=='visible'||(wakeLock&&!wakeLock.released)){
      await lock.release();return;
    }
    wakeLock=lock;
  }catch{}
}

function getAiName() { return 'Emma'; }

function stripAiSpeakerLabel(text) {
  const clean=String(text||'').trim();
  const name='Emma';
  const escaped=name.replace(/[.*+?^\${}()|[\]\\]/g,'\\$&');
  const pattern=new RegExp('^\\s*(?:'+escaped+'|AI)\\s*[:：\\-–—]\\s*','i');
  return clean.replace(pattern,'').trim();
}
function updateAiNameUi() {
  const name='Emma';
  if(ui.aiBubbleLabel) ui.aiBubbleLabel.textContent=name;
  // The former name badge now displays the live voice recognition / speaking status.
  if(ui.aiAvatarFace) ui.aiAvatarFace.setAttribute('aria-label',`${name}（みつことば AI）`);
}

function getTtsSignature() {
  return selectedEmmaRecording();
}

function updateAsrModelStatus() {
  if(!ui.asrModelStatus) return;
  const selected=appLocal.getItem(STORAGE.asrModel)==='tiny' ? 'Tiny' : 'Small';
  const state=modelCacheState;
  if(state.label===selected && state.status==='complete') {
    ui.asrModelStatus.textContent=`現在：${selected}。必要なモデルファイルはすべて保存済みです。`;
  } else if(state.label===selected && (state.status==='partial'||state.status==='missing')) {
    ui.asrModelStatus.textContent=`現在：${selected}。モデルファイルが不足しているため、次回利用時に取得します。`;
  } else {
    ui.asrModelStatus.textContent=`現在：${selected}。保存状態は会話開始時に必要ファイル単位で確認します。`;
  }
  renderModelCacheStatus();
}

function updateWebTimingDiagnostics() {
  if(!ui.webTimingDiagnostics)return;
  const t=key=>languageUI?.translate?.(key)??key;
  const format=value=>Number.isFinite(value)?`${Math.round(value)}ms`:t('未計測');
  const formatMb=value=>Number.isFinite(value)?`${(value/1_000_000).toFixed(1)}MB`:t('未計測');
  const asr=lastMoonshineDiagnostics;
  const asrText=asr
    ? `ASR ${t('端末読込')} ${format(asr.cacheReadMs)} / ${formatMb(asr.cacheReadBytes)} / ${t('通信')} ${format(asr.networkDownloadMs)} / ${formatMb(asr.networkDownloadBytes)} / WASM ${format(asr.wasmInitMs)} / ${t('モデル構築')} ${format(asr.modelBuildMs)} / ${t('合計')} ${format(asr.totalInitMs)} | `
    : '';
  const foreignAsr=languageUI?.language==='en'&&multilingualAsrDiagnostic?.totalMs!=null
    ? `Whisper ${multilingualAsrDiagnostic.threads??'?'} ${t('スレッド')} / ${t('音声')} ${multilingualAsrDiagnostic.audioSeconds}s / ${t('言語判定')} ${multilingualAsrDiagnostic.languageMs}ms / ${t('文字起こし')} ${multilingualAsrDiagnostic.transcribeMs}ms / ${t('実時間比')} ${multilingualAsrDiagnostic.realTimeFactor}x | `
    : '';
  ui.webTimingDiagnostics.textContent=
    `${t('直近計測')}: ${asrText}${foreignAsr}${t('TTS初チャンク')} ${format(lastTtsFirstChunkMillis)} / ${t('生成完了')} ${format(lastTtsGenerationCompleteMillis)} / ${t('初音')} ${format(lastTtsFirstAudioMillis)} / ${t('全体')} ${format(lastTtsTotalMillis)}`;
}

async function buildWebDiagnosticReport() {
  const semantic=semanticPanel?.snapshot||{};
  let storageEstimate=null;
  let storagePersisted='unknown';
  try { storageEstimate=await navigator.storage?.estimate?.() || null; } catch {}
  try {
    if(typeof navigator.storage?.persisted==='function') storagePersisted=await navigator.storage.persisted();
  } catch {}
  const selectedAsr=appLocal.getItem(STORAGE.asrModel)==='tiny'?'Tiny':'Small';
  const capture=mic?.getDiagnostics?.()||lastMicrophoneDiagnostics||{};
  const lines=[
    'Mitsukotoba Web diagnostics',
    `created=${new Date().toISOString()}`,
    `build=${WEB_BUILD}`,
    `urlOrigin=${location.origin}`,
    `secureContext=${window.isSecureContext}`,
    `crossOriginIsolated=${window.crossOriginIsolated}`,
    `visibility=${document.visibilityState}`,
    `userAgent=${navigator.userAgent}`,
    `language=${navigator.language}`,
    `app.language=${languageUI.language}`,
    `app.languageMode=${languageUI.mode}`,
    `mic.active=${Boolean(mic)}`,
    `mic.experimentSelected=${persistentMicrophoneEnabled(appLocal)}`,
    `mic.experimentSession=${persistentMicSession}`,
    `mic.actualReplyMode=${lastReplyMicMode}`,
    `mic.resume.trigger=${capture.resumeTrigger??'unmeasured'}`,
    `mic.resume.bufferedMs=${capture.resumeBufferedMs??'unmeasured'}`,
    `mic.resume.inputGapMs=${capture.resumeInputGapMs??'unmeasured'}`,
    `mic.restartAttempts=${micRestartAttempts}`,
    `mic.restartFailures=${micRestartFailures}`,
    `mic.lastRestartError=${lastMicRestartError}`,
    `mic.hiddenEndReason=${lastHiddenMicrophoneResult?.reason??'not-measured'}`,
    `mic.hiddenSeconds=${lastHiddenMicrophoneResult?.seconds??'not-measured'}`,
    `mic.hiddenFrames=${lastHiddenMicrophoneResult?.frames??'not-measured'}`,
    `mic.hiddenSamples=${lastHiddenMicrophoneResult?.samples??'not-measured'}`,
    `mic.hiddenReplies=${lastHiddenMicrophoneResult?.replies??'not-measured'}`,
    `mic.hiddenInputContinued=${lastHiddenMicrophoneResult?.inputContinued??'not-measured'}`,
    `mic.hiddenPipeline.frames=${lastHiddenPipelineResult?.frames??'not-measured'}`,
    `mic.hiddenPipeline.meanRms=${lastHiddenPipelineResult?.meanRms??'not-measured'}`,
    `mic.hiddenPipeline.peakRms=${lastHiddenPipelineResult?.peakRms??'not-measured'}`,
    `mic.hiddenPipeline.aboveLevelFrames=${lastHiddenPipelineResult?.aboveLevelFrames??'not-measured'}`,
    `mic.hiddenPipeline.ignoredFrames=${lastHiddenPipelineResult?.ignoredFrames??'not-measured'}`,
    `mic.hiddenPipeline.vadFrames=${lastHiddenPipelineResult?.vadFrames??'not-measured'}`,
    `mic.hiddenPipeline.speechStarts=${lastHiddenPipelineResult?.speechStarts??'not-measured'}`,
    `mic.hiddenPipeline.utterances=${lastHiddenPipelineResult?.utterances??'not-measured'}`,
    `mic.hiddenPipeline.asrStarts=${lastHiddenPipelineResult?.asrStarts??'not-measured'}`,
    `mic.hiddenPipeline.asrCompletes=${lastHiddenPipelineResult?.asrCompletes??'not-measured'}`,
    `mic.hiddenPipeline.asrNonempty=${lastHiddenPipelineResult?.asrNonempty??'not-measured'}`,
    `mic.hiddenPipeline.asrErrors=${lastHiddenPipelineResult?.asrErrors??'not-measured'}`,
    `mic.hiddenPipeline.replyStarts=${lastHiddenPipelineResult?.replyStarts??'not-measured'}`,
    `mic.hiddenPipeline.replyCompletes=${lastHiddenPipelineResult?.replyCompletes??'not-measured'}`,
    `mic.hiddenPipeline.events=${JSON.stringify(lastHiddenPipelineResult?.events??[])}`,
    `mic.hiddenPipeline.level5s=${JSON.stringify(lastHiddenPipelineResult?.level5s??[])}`,
    `mic.hiddenPipeline.worker=${JSON.stringify(lastHiddenPipelineResult?.worker??null)}`,
    `mic.hiddenPipeline.zeroSignal=${JSON.stringify(lastHiddenPipelineResult?.zeroSignal??null)}`,
    `mic.hiddenPipeline.recovery=${JSON.stringify(lastHiddenPipelineResult?.recovery??null)}`,
    `mic.contextState=${capture.contextState??'unknown'}`,
    `mic.frames=${capture.frames??'unknown'}`,
    `mic.samples=${capture.samples??'unknown'}`,
    `mic.lastRms=${capture.lastRms??'unknown'}`,
    `mic.peakRms=${capture.peakRms??'unknown'}`,
    `mic.liveTracks=${capture.liveTracks??'unknown'}`,
    `mic.mutedTracks=${capture.mutedTracks??'unknown'}`,
    `multilingual.asrStage=${multilingualAsrDiagnostic.stage}`,
    `multilingual.threadPreference=${multilingual.threadPreference}`,
    `multilingual.effectiveThreads=${multilingual.runtimeInfo?.threads??multilingualAsrDiagnostic.threads??'unknown'}`,
    `multilingual.threadIsolation=${multilingual.runtimeInfo?.isolated??'unknown'}`,
    `multilingual.languageDetectionMode=${multilingual.languageDetection}`,
    `multilingual.cachedSpokenLanguage=${multilingual.cachedSpokenLanguage??'none'}`,
    `multilingual.asrLanguage=${multilingualAsrDiagnostic.detectedLanguage??'unknown'}`,
    `multilingual.asrElapsedMs=${multilingualAsrDiagnostic.elapsedMs??'unknown'}`,
    `multilingual.audioSeconds=${multilingualAsrDiagnostic.audioSeconds??'unknown'}`,
    `multilingual.languagePass=${multilingualAsrDiagnostic.languagePass??'unknown'}`,
    `multilingual.languageMs=${multilingualAsrDiagnostic.languageMs??'unknown'}`,
    `multilingual.transcribeMs=${multilingualAsrDiagnostic.transcribeMs??'unknown'}`,
    `multilingual.totalMs=${multilingualAsrDiagnostic.totalMs??'unknown'}`,
    `multilingual.realTimeFactor=${multilingualAsrDiagnostic.realTimeFactor??'unknown'}`,
    `multilingual.model=${multilingualAsrDiagnostic.model??'unknown'}`,
    `multilingual.asrError=${multilingualAsrDiagnostic.error??'none'}`,
    `hardwareConcurrency=${navigator.hardwareConcurrency??'unknown'}`,
    `deviceMemory=${navigator.deviceMemory??'unknown'}`,
    `asr.selected=${selectedAsr}`,
    `asr.ready=${Boolean(moonshineTranscriber)}`,
    `asr.stage=${moonshineStage}`,
    `asr.lastSource=${lastMoonshineDiagnostics?.lastSource??'unmeasured'}`,
    `asr.cacheReadMs=${lastMoonshineDiagnostics?.cacheReadMs??'unmeasured'}`,
    `asr.cacheReadBytes=${lastMoonshineDiagnostics?.cacheReadBytes??'unmeasured'}`,
    `asr.cacheFiles=${lastMoonshineDiagnostics?.cacheFiles??'unmeasured'}`,
    `asr.cacheMisses=${lastMoonshineDiagnostics?.cacheMisses??'unmeasured'}`,
    `asr.networkDownloadMs=${lastMoonshineDiagnostics?.networkDownloadMs??'unmeasured'}`,
    `asr.networkDownloadBytes=${lastMoonshineDiagnostics?.networkDownloadBytes??'unmeasured'}`,
    `asr.networkFiles=${lastMoonshineDiagnostics?.networkFiles??'unmeasured'}`,
    `asr.cacheWriteMs=${lastMoonshineDiagnostics?.cacheWriteMs??'unmeasured'}`,
    `asr.wasmInitMs=${lastMoonshineDiagnostics?.wasmInitMs??'unmeasured'}`,
    `asr.modelBuildMs=${lastMoonshineDiagnostics?.modelBuildMs??'unmeasured'}`,
    `asr.totalInitMs=${lastMoonshineDiagnostics?.totalInitMs??'unmeasured'}`,
    `tts.ready=${Boolean(ttsWorker&&ttsInfoCache)}`,
    `tts.prefetchStage=${voicePrefetchDiagnostic.stage}`,
    `tts.prefetchCompleted=${voicePrefetchDiagnostic.completed}`,
    `tts.prefetchTotal=${voicePrefetchDiagnostic.total}`,
    `tts.prefetchFailed=${voicePrefetchDiagnostic.failed}`,
    `tts.prefetchLastFile=${voicePrefetchDiagnostic.lastFile??'none'}`,
    `tts.prefetchReason=${String(voicePrefetchDiagnostic.reason??'none').replace(/[\r\n]/g,' ').slice(0,160)}`,
    'tts.recording='+getTtsSignature(),
    'tts.model='+(ttsInfoCache?.model||'not initialized'),
    'tts.voice='+(ttsInfoCache?.voice||'not initialized'),
    'tts.loudnessTarget=-20LUFS',
    'tts.prerecordedPlaybackGain=1.0',
    'tts.fallbackTargetPeak=0.92',
    'tts.fallbackMaxBoost=1.8x',
    `semantic.requested=${Boolean(semantic.requested)}`,
    `semantic.mode=${semantic.mode||'unknown'}`,
    `semantic.enabled=${Boolean(semantic.enabled)}`,
    `semantic.ready=${Boolean(semantic.ready)}`,
    `semantic.failed=${Boolean(semantic.failed)}`,
    `semantic.status=${semantic.status?.message||'unknown'}`,
    `interaction.enabled=true`,
    `routing.auditLimit=20`,
    `routing.auditPrivacy=no_transcript_or_name`,
    `history.enabled=${historyEnabled(appLocal)}`,
    `autoRespond=${ui.autoRespond?.checked!==false}`,
    `keepAwake=${ui.keepAwake?.checked!==false}`,
    `playSentenceCount=${preferredSentenceCount(STORAGE.playSentenceCount)}`,
    `colorMode=${appLocal.getItem(STORAGE.colorMode)||'vivid'}`,
    `tts.firstChunkMs=${lastTtsFirstChunkMillis??'unmeasured'}`,
    `tts.generationCompleteMs=${lastTtsGenerationCompleteMillis??'unmeasured'}`,
    `tts.firstAudioMs=${lastTtsFirstAudioMillis??'unmeasured'}`,
    `tts.totalMs=${lastTtsTotalMillis??'unmeasured'}`,
    `storage.usageBytes=${storageEstimate?.usage??'unknown'}`,
    `storage.quotaBytes=${storageEstimate?.quota??'unknown'}`,
    `storage.persisted=${storagePersisted}`,
    `storage.persistenceState=${storagePersistenceState}`,
    `modelCache.status=${modelCacheState.status}`,
    `modelCache.label=${modelCacheState.label??'unverified'}`,
    `modelCache.entryCount=${modelCacheState.entryCount??'unknown'}`,
    `modelCache.presentFiles=${modelCacheState.presentFiles??'unknown'}`,
    `modelCache.expectedFiles=${modelCacheState.expectedFiles??'unknown'}`,
    `modelCache.presentBytes=${modelCacheState.presentBytes??'unknown'}`,
    `modelCache.expectedBytes=${modelCacheState.expectedBytes??'unknown'}`,
    `modelCache.aliasHits=${modelCacheState.aliasHits??0}`,
    `modelCache.missingFiles=${modelCacheState.missingFiles?.join(',')||'none'}`,
    `modelCache.previousSnapshot=${previousModelCacheSnapshot?JSON.stringify(previousModelCacheSnapshot):'none'}`,
    `modelCache.lastLoss=${lastModelCacheLoss?JSON.stringify(lastModelCacheLoss):'none'}`,
  ];
  const routingHistory=semantic.routingHistory||[];
  lines.push(`routing.turnCount=${routingHistory.length}`);
  if(routingHistory.length){
    lines.push('routing.turns.begin');
    for(const entry of routingHistory)lines.push('routing.turn='+JSON.stringify(entry));
    lines.push('routing.turns.end');
  }
  if(runtimeDiagnosticEvents.length){
    lines.push('runtimeErrors.begin');
    for(const event of runtimeDiagnosticEvents){
      lines.push(`${event.at} kind=${event.kind} name=${event.name} message=${event.message}`);
    }
    lines.push('runtimeErrors.end');
  }
  if(semantic.result?.topic){
    lines.push(
      `semantic.lastTopic=${semantic.result.topic.id}`,
      `semantic.lastProbability=${semantic.result.topic.probability}`,
      `semantic.lastMargin=${semantic.result.topic.margin}`,
      `semantic.lastElapsedMs=${semantic.result.elapsedMs??'unknown'}`,
    );
  }
  const diag=audioDiagnostics.snapshot();
  lines.push(
    `conversationSentenceCount=${preferredConversationReplyMode()}`,
    `bgm.enabled=${Boolean(conversationBgmRequested)}`,
    `bgm.mode=${conversationBgmMode||'unknown'}`,
    `bgm.volume=${conversationBgm.volume}`,
    `bgm.ducked=${Boolean(conversationBgm.ducked)}`,
    `bgm.effectiveGain=${conversationBgm.outputVolume()}`,
    `reply.active=${Boolean(speaking||playbackReservation)}`,
    `reply.interruptible=${Boolean(playbackReservation?.interruptible)}`,
    `reply.ducked=${Boolean(playbackReservation?.ducked)}`,
    `reply.sequenceIndex=${replySequence?replySequence.index:'none'}`,
    `reply.sequenceLength=${replySequence?replySequence.replies.length:0}`,
    `reply.interruptedCount=${diag.reply.interruptedCount}`,
    `reply.lastInterruptReason=${diag.reply.lastInterruptReason}`,
    `aec.engine=${diag.aec.engine}`,
    `aec.active=${diag.aec.active}`,
    `aec.sampleRate=${diag.aec.sampleRate??'unknown'}`,
    `aec.resEnabled=${diag.aec.resEnabled}`,
    `aec.inRms=${diag.aec.inRms??'unmeasured'}`,
    `aec.refRms=${diag.aec.refRms??'unmeasured'}`,
    `aec.outRms=${diag.aec.outRms??'unmeasured'}`,
    `aec.erleDb=${diag.aec.erleDb??'unmeasured'}`,
    `aec.refActiveFrames=${diag.aec.refActiveFrames}`,
    `aec.estimatedLagMs=${diag.aec.estimatedLagMs??'unmeasured'}`,
    `aec.tailSaturationRatio=${diag.aec.tailSaturationRatio??'unmeasured'}`,
    `aec.divergenceClamps=${diag.aec.divergenceClamps??0}`,
    `aec.divergenceResets=${diag.aec.divergenceResets??0}`,
    `aec.workletAvgMs=${diag.aec.workletAvgMs??'unmeasured'}`,
    `aec.workletMaxMs=${diag.aec.workletMaxMs??'unmeasured'}`,
    `aec.overruns=${diag.aec.overruns}`,
    `vad.mode=${appLocal.getItem(STORAGE.endpointMode)==='legacy'?'legacy':'silero'}`,
    `vad.starts=${diag.vad.starts}`,
    `vad.cancels=${diag.vad.cancels}`,
    `vad.utterances=${diag.vad.utterances}`,
    `vad.sileroPendingMax=${diag.vad.sileroPendingMax}`,
    `asr.runs=${diag.asr.runs}`,
    `asr.emptyCount=${diag.asr.emptyCount}`,
    `asr.nonMeaningfulCount=${diag.asr.nonMeaningfulCount}`,
    `asr.lastCharBucket=${diag.asr.lastCharBucket}`,
    `asr.lastHasJa=${diag.asr.lastHasJa??'unknown'}`,
    `echoReject.count=${diag.echoReject.count}`,
    `echoReject.lastReason=${diag.echoReject.lastReason}`,
    `echoReject.lastScore=${diag.echoReject.lastScore??'none'}`,
    `routing.rejectedCount=${diag.routing.rejectedCount}`,
    `routing.rejectedTurns=${JSON.stringify(diag.routing.rejectedTurns)}`,
    `semantic.lastCancelReason=${diag.semantic.lastCancelReason}`,
    `audioTimeline=${JSON.stringify(diag.events)}`,
  );
  return lines.join('\n')+'\n';
}

async function copyTextToClipboard(text) {
  if(navigator.clipboard?.writeText){
    await navigator.clipboard.writeText(text);
    return;
  }
  const area=document.createElement('textarea');
  area.value=text;
  area.style.position='fixed';
  area.style.opacity='0';
  document.body.append(area);
  area.select();
  const ok=document.execCommand('copy');
  area.remove();
  if(!ok)throw new Error('clipboard unavailable');
}

function updateRuntimeBackend() {
  if(languageUI.language==='en'){
    const threads=multilingual?.runtimeInfo?.threads;
    ui.runtimeBackend.textContent=`Whisper Small · multilingual / E5 · WASM CPU${threads?` ${threads} threads`:''}`;
    return;
  }
  if(languageUI.language!=='ja'){
    const name=asrInfoCache?.engine;
    ui.runtimeBackend.textContent=name
      ?`ASR: ${name} / E5 · WASM CPU`
      :`ASR: ${FIXED_ASR_MODELS[languageUI.language]||'fixed-language ASR'} (not initialized)`;
    return;
  }
  if(!asrInfoCache || !ttsInfoCache){
    ui.runtimeBackend.textContent='推論: 未初期化';
    return;
  }
  const asrLabel=asrInfoCache?.architecture==='small_streaming' ? 'Small' : 'Tiny';
  ui.runtimeBackend.textContent=`ASR: Moonshine Japanese ${asrLabel} Streaming / 端末内WASM ・ 音声: 選んだ声 / 保存済み音声`;
}

function updateAppearanceSettings() {
  const mode=ui.colorMode.value;
  ui.vividPaletteRow.classList.toggle('hidden',mode!=='vivid');
  ui.softPaletteRow.classList.toggle('hidden',mode!=='soft');
  ui.filledPaletteRow.classList.toggle('hidden',mode!=='filled');
  const descriptions={
    soft:'明るくやさしい配色です。グラデーションでは顔と飾りの色がゆっくり変わります。',
    vivid:'白い顔に、耳や頭の飾りの鮮やかな色が映える配色です。グラデーションでも白い部分はそのままです。',
    filled:'濃い飾り色と、顔や体にも薄く色を付けた配色です。グラデーションでは顔と飾りの色がゆっくり変わります。'
  };
  for(const id of ['colorMode','softPalette','vividPalette','filledPalette'])syncChoiceButtons($(id));
  ui.colorModeDescription.textContent=descriptions[mode]||'';
  ui.gradientDescription.textContent=GRADIENT_DESCRIPTIONS[mode]||'';
}

function applyAppearance() {
  if(appearanceTimer){clearInterval(appearanceTimer);appearanceTimer=null;}
  const savedMode=appLocal.getItem(STORAGE.colorMode);
  const {mode,vivid}=normalizeColorSettings(savedMode||ui.colorMode.value, appLocal.getItem(STORAGE.vivid)||ui.vividPalette.value);
  if(savedMode==='mono_red'||savedMode==='color_shift'){
    appLocal.setItem(STORAGE.colorMode,mode);
    appLocal.setItem(STORAGE.vivid,vivid);
  }
  const soft=normalizeSoftPalette(appLocal.getItem(STORAGE.soft)||ui.softPalette.value);
  const filled=normalizeFilledPalette(appLocal.getItem(STORAGE.filled)||ui.filledPalette.value);
  ui.filledPalette.value=filled;
  ui.colorMode.value=mode;
  ui.vividPalette.value=vivid;
  ui.softPalette.value=soft;
  const selected=mode==='soft' ? soft : mode==='filled' ? filled : vivid;
  if(selected==='gradient'){
    const update=()=>{
      const hue=((Date.now()/GRADIENT_CYCLE_MS*360)%360+360)%360;
      setPalette(shiftingPalette(hue,mode));
    };
    update();
    appearanceTimer=setInterval(update,500);
    return;
  }
  setPalette(mode==='soft' ? SOFT_PALETTES[soft] : mode==='filled' ? FILLED_PALETTES[filled] : VIVID_PALETTES[vivid]);
}

function setPalette(palette) {
  if(!palette)return;
  const root=document.documentElement.style;
  root.setProperty('--face',palette.face);
  root.setProperty('--accent',palette.accent);
  root.setProperty('--dark',palette.dark);
  root.setProperty('--blush',palette.blush);
  root.setProperty('--mouth',palette.mouth);
  root.setProperty('--tongue',palette.tongue);
}

function delay(ms){return new Promise(r=>setTimeout(r,ms));}

function withTimeout(promise,ms,message){
  let timer;
  const timeout=new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(new Error(message)),ms);
  });
  return Promise.race([promise,timeout]).finally(()=>clearTimeout(timer));
}

async function ensureMoonshineIsolation({isCurrent=()=>true,manualStartAfterReload=false}={}) {
  if(!isCurrent())return false;
  const locale=languageUI?.language||'ja';
  const streaming=locale==='ja'||MOONSHINE_SPECIALIST_LANGUAGES.includes(locale);
  const imported=locale==='en'&&await hasImportedAcftModel();
  if(!isCurrent())return false;
  const required=streaming||imported;
  if(!required && (locale!=='en'||whisperPerformanceSettings().threads==='1'))return true;
  if(window.crossOriginIsolated && typeof SharedArrayBuffer === 'function') {
    appSession.removeItem('emma_coi_reload_count');
    return true;
  }
  if(!('serviceWorker' in navigator)) {
    if(!required)return true; // Legacy ONNX WASM single-thread fallback.
    throw new Error('このブラウザではMoonshineに必要なService Workerを利用できません。');
  }

  const registration=await navigator.serviceWorker.register('./service-worker.js?v=20261104-settings-why-r1',{updateViaCache:'none'});
  await registration.update().catch(()=>{});

  const candidate=registration.installing || registration.waiting;
  if(candidate && candidate.state!=='activated') {
    await Promise.race([
      new Promise(resolve=>{
        const onState=()=>{
          if(candidate.state==='activated' || candidate.state==='redundant'){
            candidate.removeEventListener('statechange',onState);
            resolve();
          }
        };
        candidate.addEventListener('statechange',onState);
        onState();
      }),
      delay(5000)
    ]);
  }

  if(!isCurrent())return false;
  if(window.crossOriginIsolated && typeof SharedArrayBuffer === 'function') return true;

  const reloadCount=Number(appSession.getItem('emma_coi_reload_count')||'0');
  if(reloadCount<2) {
    // An in-memory fallback does not survive navigation. Avoid a reload loop.
    if(!appSession.setItem('emma_coi_reload_count',String(reloadCount+1)))
      throw Error('ブラウザの保存設定を確認してから再試行してください。');
    if(manualStartAfterReload) appSession.setItem('emma_coi_manual_start','1');
    location.reload();
    return false;
  }

  if(!required)return true; // Legacy ONNX can use single-thread fallback.
  throw new Error('Moonshineに必要なブラウザ分離を有効にできませんでした。通常のブラウザタブで開き直してください。');
}

window.addEventListener('load',()=>{
  if(!VISUAL_CUE_TRIAL && 'serviceWorker' in navigator) {
    // Register for offline assets now. Reload for isolation only when ASR starts,
    // so background setup cannot discard settings or Japanese text being edited.
    navigator.serviceWorker.register('./service-worker.js?v=20261104-settings-why-r1',{updateViaCache:'none'}).catch(error=>console.warn('Service Worker setup:',error));
  }
});
