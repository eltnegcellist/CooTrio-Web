# CooTrio / みつことば

[English](#english) · [日本語](#日本語)

## English

English moments shared by a parent, a baby, and AI.

[Open the app](https://cootrio-web.pages.dev/)

The app is called “みつことば” in Japanese and “CooTrio” internationally. Speech recognition, topic and interaction classification, prerecorded English playback, and illustrations run in your browser. First use requires model downloads and microphone permission. Please check your available data allowance and storage space.

### Models

Japanese uses Moonshine Small Streaming and Ruri INT8. Other supported languages use their dedicated ASR models and E5. Multilingual mode uses Whisper Small. A fixed language does not automatically fall back to a different ASR model.

Ruri is downloaded from the existing [ruri_int8 repository](https://github.com/eltnegcellist/ruri_int8), with a pinned commit and SHA-256 verification. See the [in-app inventory](https://cootrio-web.pages.dev/licenses.html?lang=en) for other models and their terms.

### Browser requirements

Use an up-to-date browser with microphone, WebAssembly, Service Worker, and browser storage support. Offline use after downloading models depends on what remains saved on your device. Operation while the screen is locked depends on the OS and browser.

The app path differs from the old site. You may need to download models again, grant microphone permission again, and reinstall the PWA. Migration of the old site's saved data is not guaranteed.

### Releases

v1.4.5 improves microphone continuity and continuous reply playback and uses Whisper Small q8 for Korean recognition.

v1.4.0 adds continuous English replies with voice interruption. Conversation history groups replies under the original utterance and topic, with a replay button for each reply.

v1.3.3 shows Emma sleeping before and after conversation, simplifies the welcome headline, and displays the version at the bottom of Settings.

v1.3.2 improves conversation continuity, recorded playback, offline startup, and multilingual display.

v1.3.1 uses plain speech-recognition labels during setup and downloads.

v1.3.0 adds Emma’s A3 recordings, three-sentence playback by default, and an optional blank screen during conversations.

This repository contains official CooTrio Web releases. Release versions, model identifiers, and application file hashes are recorded in `release-manifest.json`.

### Third-party notices

[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), the [license inventory](licenses.html?lang=en), and notices accompanying individual files are retained. The inventory lists model-specific terms and outstanding verification items.

## 日本語

親と赤ちゃんとAI、3人でつくる英語の時間。

[アプリを開く](https://cootrio-web.pages.dev/)

日本語では「みつことば」、海外向けには「CooTrio」と表示します。音声認識、話題・やりとりの判定、採用済み英語音声、イラストはブラウザ内で動作します。初回はモデル取得とマイク許可が必要です。通信量と保存容量をご確認ください。

### モデル

日本語はMoonshine Small StreamingとRuri INT8、他の対応言語は各専用ASRとE5を使用します。MultilingualはWhisper Smallを使用します。固定言語で別のASRへ自動置換しません。

Ruriモデルは[既存のruri_int8](https://github.com/eltnegcellist/ruri_int8)から固定コミット・SHA-256検証付きで取得します。その他のモデルとライセンスは[アプリ内の一覧](https://cootrio-web.pages.dev/licenses.html)を参照してください。

### 利用環境

マイク、WebAssembly、Service Worker、保存領域を利用できる最新のブラウザで開いてください。モデル取得後のオフライン利用は保存状態に依存します。画面ロック中の動作はOS・ブラウザに依存します。

旧サイトとはアプリのパスが異なります。モデルの再取得、マイクの再許可、PWAの再インストールが必要になる場合があります。旧サイトの保存状態の引き継ぎは保証しません。

### リリース

v1.4.5では、マイク入力の継続と連続応答を改善し、韓国語の音声認識をWhisper Small q8に変更しました。

v1.4.0では、英語の連続再生と、発話による割り込みに対応しました。会話履歴には聞き取った言葉と話題を先頭に表示し、英語の返答を一つずつ聞き直せます。

v1.3.3では、呼びかけの開始前・停止後にEmmaが眠る表示を追加し、初回画面の英語見出しを簡潔にしました。設定の末尾でバージョンを確認できます。

v1.3.2では、会話の継続、収録音声の再生、オフライン起動、多言語表示を改善しました。

v1.3.1では、準備・ダウンロード画面に「音声認識」と表示します。

v1.3.0では、EmmaのA3音源、既定の3文再生、会話中に画面を黒くする設定を追加しました。

このリポジトリではCooTrio Webの正式リリースを公開しています。リリースのバージョン、モデル識別情報、アプリファイルのハッシュは `release-manifest.json` に記録しています。

### 第三者通知

[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)、[ライセンス一覧](licenses.html)、各ファイル付属の通知を保持しています。モデルごとの条件と未解決の確認事項は一覧に記載しています。
