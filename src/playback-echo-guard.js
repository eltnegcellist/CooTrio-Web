// Overlap-based multi-layer self-echo guard for CooTrio Web (Patch 5).
// Only active when an utterance's capture interval overlaps recent Emma playback.
// Never rejects Japanese utterances containing English loanwords or code-switching.

const EN_STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'am', 'was', 'were', 'be', 'been',
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'by', 'from', 'as',
  'and', 'or', 'but', 'if', 'it', 'its', 'i', 'im', 'you', 'your',
  'we', 'our', 'they', 'he', 'she', 'this', 'that', 'these', 'those',
  'so', 'do', 'did', 'does', 'my', 'me', 'us', 'just', 'now', 'here',
]);

const JP_SCRIPT_RE = /[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf\u3400-\u4dbf]/;
const LATIN_WORD_RE = /[a-zA-Z]{2,}/;
const KATAKANA_ONLY_RE = /^[\u30a1-\u30f6\u30fc\u30fb]+$/;
const SMALL_KANA_RE = /[ァィゥェォャュョヮ]/g;

// Compact Katakana -> rough Latin phonetic map for Layer 2C multi-word echo matching.
const KANA_DIGRAPHS = {
  キャ: 'kya', キュ: 'kyu', キョ: 'kyo', シャ: 'sha', シュ: 'shu', ショ: 'sho',
  チャ: 'cha', チュ: 'chu', チョ: 'cho', ニャ: 'nya', ニュ: 'nyu', ニョ: 'nyo',
  ヒャ: 'hya', ヒュ: 'hyu', ヒョ: 'hyo', ミャ: 'mya', ミュ: 'myu', ミョ: 'myo',
  リャ: 'rya', リュ: 'ryu', リョ: 'ryo', ギャ: 'gya', ギュ: 'gyu', ギョ: 'gyo',
  ジャ: 'ja', ジュ: 'ju', ジョ: 'jo', ビャ: 'bya', ビュ: 'byu', ビョ: 'byo',
  ピャ: 'pya', ピュ: 'pyu', ピョ: 'pyo', ティ: 'ti', ディ: 'di', デュ: 'dyu',
  ファ: 'fa', フィ: 'fi', フェ: 'fe', フォ: 'fo', ウィ: 'wi', ウェ: 'we', ウォ: 'wo',
  ヴァ: 'va', ヴィ: 'vi', ヴェ: 've', ヴォ: 'vo', シェ: 'she', ジェ: 'je', チェ: 'che',
  ツァ: 'tsa', ツィ: 'tsi', ツェ: 'tse', ツォ: 'tso',
};
const KANA_SINGLE = {
  ア: 'a', イ: 'i', ウ: 'u', エ: 'e', オ: 'o',
  カ: 'ka', キ: 'ki', ク: 'ku', ケ: 'ke', コ: 'ko',
  サ: 'sa', シ: 'shi', ス: 'su', セ: 'se', ソ: 'so',
  タ: 'ta', チ: 'chi', ツ: 'tsu', テ: 'te', ト: 'to',
  ナ: 'na', ニ: 'ni', ヌ: 'nu', ネ: 'ne', ノ: 'no',
  ハ: 'ha', ヒ: 'hi', フ: 'fu', ヘ: 'he', ホ: 'ho',
  マ: 'ma', ミ: 'mi', ム: 'mu', メ: 'me', モ: 'mo',
  ヤ: 'ya', ユ: 'yu', ヨ: 'yo',
  ラ: 'ra', リ: 'ri', ル: 'ru', レ: 're', ロ: 'ro',
  ワ: 'wa', ヲ: 'wo', ン: 'n',
  ガ: 'ga', ギ: 'gi', グ: 'gu', ゲ: 'ge', ゴ: 'go',
  ザ: 'za', ジ: 'ji', ズ: 'zu', ゼ: 'ze', Зо: 'zo', ゾ: 'zo',
  ダ: 'da', ヂ: 'ji', ヅ: 'zu', デ: 'de', ド: 'do',
  バ: 'ba', ビ: 'bi', ブ: 'bu', ベ: 'be', ボ: 'bo',
  パ: 'pa', ピ: 'pi', プ: 'pu', ペ: 'pe', ポ: 'po',
  ヴ: 'v', ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o',
  ャ: 'ya', ュ: 'yu', ョ: 'yo', ッ: '', ー: '', '・': '',
};

function normalizeAsciiWords(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function contentWords(words) {
  return words.filter(w => w.length >= 2 && !EN_STOPWORDS.has(w));
}

function charTrigrams(text) {
  const s = String(text || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const set = new Set();
  for (let i = 0; i + 3 <= s.length; i++) set.add(s.slice(i, i + 3));
  return set;
}

function phoneticSkeleton(latin) {
  // Collapse English/Katakana phonetic differences (l/r, v/b, th/s, vowels/double letters).
  return String(latin || '')
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/sh/g, 's')
    .replace(/ch/g, 't')
    .replace(/th/g, 's')
    .replace(/wh/g, 'w')
    .replace(/gh/g, '')
    .replace(/[lr]/g, 'r')
    .replace(/[vb]/g, 'b')
    .replace(/[cjq]/g, 'k')
    .replace(/[sz]/g, 's')
    .replace(/[dt]/g, 't')
    .replace(/[aeiouyw]/g, '')
    .replace(/(.)\1+/g, '$1');
}

function katakanaToLatin(katakana) {
  let out = '';
  for (let i = 0; i < katakana.length; i++) {
    const pair = katakana.slice(i, i + 2);
    if (KANA_DIGRAPHS[pair]) {
      out += KANA_DIGRAPHS[pair];
      i++;
    } else if (KANA_SINGLE[katakana[i]] !== undefined) {
      out += KANA_SINGLE[katakana[i]];
    }
  }
  return out;
}

function countMorae(katakana) {
  return katakana.replace(/・/g, '').replace(SMALL_KANA_RE, '').length;
}

export class PlaybackHistory {
  constructor({ maxItems = 5 } = {}) {
    this.maxItems = maxItems;
    this.items = [];
  }

  clear() {
    this.items = [];
  }

  recordStart(text, startMs) {
    const clean = String(text || '').trim();
    if (!clean || !Number.isFinite(startMs)) return null;
    const entry = { text: clean, startMs, endMs: null };
    this.items.push(entry);
    if (this.items.length > this.maxItems) this.items.splice(0, this.items.length - this.maxItems);
    return entry;
  }

  recordEnd(entry, endMs) {
    if (!entry || !Number.isFinite(endMs)) return;
    entry.endMs = Math.max(entry.startMs, endMs);
  }

  overlappingClips(intervals, { leadMs = 100, tailMs = 450 } = {}) {
    const list = Array.isArray(intervals) ? intervals : intervals ? [intervals] : [];
    const valid = list.filter(
      iv => iv && Number.isFinite(iv.captureStartMs) && Number.isFinite(iv.captureEndMs)
    );
    if (!valid.length || !this.items.length) return [];
    return this.items.filter(clip => {
      const clipStart = clip.startMs - leadMs;
      const clipEnd = (clip.endMs === null ? Infinity : clip.endMs) + tailMs;
      return valid.some(iv => iv.captureEndMs >= clipStart && iv.captureStartMs <= clipEnd);
    });
  }
}

function longestContiguousMatch(wordsA, wordsB) {
  if (!wordsA.length || !wordsB.length) return 0;
  let best = 0;
  for (let i = 0; i < wordsA.length; i++) {
    for (let j = 0; j < wordsB.length; j++) {
      let k = 0;
      while (i + k < wordsA.length && j + k < wordsB.length && wordsA[i + k] === wordsB[j + k]) k++;
      if (k > best) best = k;
    }
  }
  return best;
}

// Evaluate parent-speech provenance independently of topic classification (Codex 430a62e P1).
// Returns true when an utterance that already passed self-echo filtering has independent
// evidence of genuine parent speech rather than a brief post-clip reverberation artifact.
export function hasParentSpeechEvidence({ transcript, language = 'ja', intervals = [], overlappedClips = [] } = {}) {
  const clean = String(transcript || '').replace(/\s+/g, ' ').trim();
  if (!clean) return false;

  // 1. Temporal evidence: active VOICED speech continues >=500ms past the end of the latest
  // overlapped clip. Never use captureEndMs here because Silero's PCM slice includes ~1100ms
  // of trailing silence + 140ms post-roll after the last voiced frame (Codex febf9c0 P1).
  const list = Array.isArray(intervals) ? intervals : intervals ? [intervals] : [];
  const voicedEnds = list.map(iv => iv?.voicedEndMs).filter(Number.isFinite);
  if (voicedEnds.length && overlappedClips.length && overlappedClips.every(c => Number.isFinite(c.endMs))) {
    const maxClipEnd = Math.max(...overlappedClips.map(c => c.endMs));
    const maxVoicedEnd = Math.max(...voicedEnds);
    if (maxVoicedEnd - maxClipEnd >= 500) return true;
  }

  // 2. Linguistic substance evidence (already cleared detectPlaybackEcho):
  // Brief reverberation misrecognitions like "くちゅー" (4 chars) fall below this bar,
  // while genuine generic or topic-less parent speech ("今日は会社で会議でした",
  // "青い四角を机の上に置いてください", "ミルクを飲もうね") clearly exceeds it.
  if (language === 'ja') {
    const stripped = clean.replace(/[\s、。！？!?.,'"「」『』()（）ー…]/g, '');
    return stripped.length >= 6;
  }
  const words = clean.split(/\s+/).filter(Boolean);
  return words.length >= 2 && clean.replace(/\s+/g, '').length >= 6;
}

export function detectPlaybackEcho({ transcript, language = 'ja', overlappedClips = [] } = {}) {
  const clean = String(transcript || '').replace(/\s+/g, ' ').trim();
  if (!clean || !overlappedClips.length) return { isEcho: false, layer: null, score: 0 };

  const jpMatches = clean.match(/[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf\u3400-\u4dbf]/g);
  const jpCharCount = jpMatches ? jpMatches.length : 0;

  // Layer 2A (all 12 languages): lexical / contiguous / trigram overlap with played English clips.
  // If the utterance contains >=3 Japanese characters (e.g. "Good job、上手にできたね"), it is
  // genuine parent code-switching, so do NOT reject on ASCII overlap alone.
  const tWords = normalizeAsciiWords(clean);
  if (tWords.length > 0 && jpCharCount <= 2) {
    const tContent = new Set(contentWords(tWords));
    const tTrigrams = charTrigrams(clean);
    const clipTexts = [...overlappedClips.map(c => c.text), overlappedClips.map(c => c.text).join(' ')];

    for (const clipText of clipTexts) {
      const cWords = normalizeAsciiWords(clipText);
      if (!cWords.length) continue;
      const cWordSet = new Set(cWords);
      const cContent = new Set(contentWords(cWords));

      let sharedContent = 0;
      for (const w of tContent) if (cContent.has(w)) sharedContent++;
      const contentCoverage = tContent.size ? sharedContent / tContent.size : 0;

      let unmatchedContent = 0;
      for (const w of tContent) if (!cWordSet.has(w)) unmatchedContent++;

      let sharedAll = 0;
      for (const w of tWords) if (cWordSet.has(w)) sharedAll++;
      const allCoverage = sharedAll / tWords.length;

      const contiguous = longestContiguousMatch(tWords, cWords);

      // Strong contiguous match (>=5 consecutive words, or >=4 consecutive with no novel content
      // or tiny JA noise prefix) catches partial-onset echoes like
      // "Could you help? That's just right. You did so well." and "口を…That's just right.You just so well."
      if (sharedContent >= 2 && (contiguous >= 5 || (contiguous >= 4 && (unmatchedContent === 0 || jpCharCount > 0)))) {
        return { isEcho: true, layer: '2A-contiguous', score: Number((contiguous / tWords.length).toFixed(3)) };
      }

      // When a tiny 1-2 char Japanese artifact precedes English echo, require >=5 English words
      if (jpCharCount > 0) {
        if (tWords.length >= 5 && sharedContent >= 3 && allCoverage >= 0.55) {
          return { isEcho: true, layer: '2A-mixed-echo', score: Number(allCoverage.toFixed(3)) };
        }
        continue;
      }

      // Exact short/medium echo where every word comes from the played clip (e.g. "Good job!"),
      // requiring >=2 content words so single words ("Milk", "Hello") are never rejected.
      if (tWords.length >= 2 && sharedContent >= 2 && allCoverage === 1 && unmatchedContent === 0) {
        return { isEcho: true, layer: '2A-exact', score: 1 };
      }

      // Protect short/medium parent utterances (<=6 words) that add a novel content word/name
      // not in the played clip (e.g. "Good job, Akira!", "That's just right, my Akira") when
      // there is no >=4-word contiguous echo span.
      if (tWords.length <= 6 && unmatchedContent >= 1 && contiguous < 4) continue;

      if (tWords.length >= 4 && sharedContent >= 2 && contentCoverage >= 0.65) {
        return { isEcho: true, layer: '2A-content', score: Number(contentCoverage.toFixed(3)) };
      }
      if (tWords.length >= 4 && allCoverage >= 0.60) {
        return { isEcho: true, layer: '2A-words', score: Number(allCoverage.toFixed(3)) };
      }
      if (tWords.length >= 4 && tTrigrams.size >= 8) {
        const cTrigrams = charTrigrams(clipText);
        let sharedTri = 0;
        for (const tri of tTrigrams) if (cTrigrams.has(tri)) sharedTri++;
        const triCov = sharedTri / tTrigrams.size;
        if (triCov >= 0.45) {
          return { isEcho: true, layer: '2A-trigram', score: Number(triCov.toFixed(3)) };
        }
      }
    }
  }

  // Layer 2B (Japanese only + overlap): pure Latin hallucination MUST also show independent
  // lexical or trigram evidence against the overlapped playback (never reject unrelated proper
  // nouns like "Minecraft" or short parent praise with a novel name like "That's just right, my Akira").
  if (language === 'ja' && jpCharCount === 0 && LATIN_WORD_RE.test(clean) && tWords.length >= 3) {
    const combinedClip = overlappedClips.map(c => c.text).join(' ');
    const cWords = normalizeAsciiWords(combinedClip);
    const cWordSet = new Set(cWords);
    const tContent = new Set(contentWords(tWords));
    let unmatchedContent = 0;
    for (const w of tContent) if (!cWordSet.has(w)) unmatchedContent++;
    const contiguous = longestContiguousMatch(tWords, cWords);
    if (!(tWords.length <= 6 && unmatchedContent >= 1 && contiguous < 4)) {
      let sharedAny = 0;
      for (const w of tWords) if (cWordSet.has(w)) sharedAny++;
      const tTrigrams = charTrigrams(clean);
      const cTrigrams = charTrigrams(combinedClip);
      let sharedTri = 0;
      for (const tri of tTrigrams) if (cTrigrams.has(tri)) sharedTri++;
      const triCov = tTrigrams.size ? sharedTri / tTrigrams.size : 0;
      if (sharedAny >= 2 || (sharedAny >= 1 && triCov >= 0.20) || triCov >= 0.30) {
        return { isEcho: true, layer: '2B-ja-latin', score: Number(Math.max(sharedAny / tWords.length, triCov).toFixed(3)) };
      }
    }
  }

  // Layer 2C (Japanese only + overlap): Katakana-only phonetic match requiring
  // >= 2 distinct overlapped English content words AND >= 6 morae (never single loanwords).
  if (language === 'ja') {
    const stripped = clean.replace(/[\s、。！？!?.,'"「」『』()（）]/g, '');
    if (stripped.length > 0 && KATAKANA_ONLY_RE.test(stripped) && countMorae(stripped) >= 6) {
      const skel = phoneticSkeleton(katakanaToLatin(stripped));
      if (skel.length >= 4) {
        const clipContent = new Set();
        for (const clip of overlappedClips) {
          for (const w of contentWords(normalizeAsciiWords(clip.text))) clipContent.add(w);
        }
        const matchedWords = new Set();
        for (const w of clipContent) {
          const wSkel = phoneticSkeleton(w);
          if (wSkel.length >= 2 && skel.includes(wSkel)) matchedWords.add(w);
        }
        if (matchedWords.size >= 2) {
          return { isEcho: true, layer: '2C-ja-katakana', score: matchedWords.size };
        }
      }
    }
  }

  return { isEcho: false, layer: null, score: 0 };
}
