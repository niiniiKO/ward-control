# WardFlow — 病棟患者タスク＆検査管理アプリ

入院前から退院後まで一気通貫で管理する、高効率・レスポンシブ・PWA対応の病棟業務コックピットです。
ビルド不要（静的HTML/CSS/JS）で構成されており、そのまま **Firebase Hosting** にデプロイしてPC・スマホから利用できます。

## 主な機能

- **3タブ構成（システム日時と完全連動）**
  - **🏥 入院中**: フィルター（全員 / 今日の検査 / 結果待ち / イベントあり / 退院・転科調整 / 処方未確認）、超コンパクトカード、状態色分け（退院調整中＝エメラルド、転科・転院調整中＝スカイ）
  - **📥 入院予定**: 入院予定日になると自動で「入院中」タブへ移動（未完了タスクは引き継ぎアラート表示）
  - **📤 退院・転科後**: 退院予定日の翌日になると自動で移動。全タスク完了後に「アーカイブ」で非表示化（アーカイブ済み表示・復元も可能）
- **3階層UX分離**
  - 一覧（確認・ワンタップ完了のみ）→ **開く**（詳細閲覧・簡単検査追加）→ **編集**（基本情報・イベント・その他タスク・削除）
- **曜日連動ルーチンリセット**
  - 日付ごとにチェック状態を管理するため、日付変更と同時に自動リセット（複数端末間の競合なし）
  - 注射処方デー・内服処方デーを曜日単位で設定でき、該当曜日のみ処方ボタンを表示
- **検査管理（2タイプ）**
  - 即日結果タイプ（採血・Xp・CTなど）：当日分のみ一覧カードに表示
  - 結果待ちタイプ（血培・尿培養など）：完了まで保持し、一覧には件数バッジのみ表示、詳細画面で提出日と経過日数を確認
- **PWA対応 & Firebaseリアルタイム同期**
  - スマホ・PCのホーム画面に追加可能
  - 設定画面（⚙️）または `public/firebase-config.js` でFirebaseに接続すると複数端末間でリアルタイム同期

---

## ファイル構成

```text
wardflow/
├── public/
│   ├── index.html
│   ├── styles.css
│   ├── firebase-config.js   # Firebase設定（事前埋め込み用・任意）
│   ├── manifest.json        # PWAマニフェスト
│   ├── sw.js                # Service Worker（オフライン対応）
│   ├── icons/               # PWAアイコン (SVG / 192 / 512)
│   └── js/
│       ├── constants.js     # 既定値・テンプレート・サンプルデータ
│       ├── dateUtils.js     # 日付・曜日・相対日数ユーティリティ
│       ├── lifecycle.js     # 自動遷移・フィルター・ルーチン判定
│       ├── store.js         # Firebase Firestore + LocalStorage 二重対応ストア
│       └── app.js           # UI描画・イベント制御
├── firebase.json            # Firebase Hosting / Firestore 設定
├── firestore.rules          # Firestore セキュリティルール
├── firestore.indexes.json
├── .firebaserc.example
└── start-local.ps1          # Node不要のローカル起動スクリプト（Windows用）
```

---

## ローカルでの動作確認

### 方法1: そのまま開く
`public/index.html` をブラウザで直接開くだけで、ローカルモード（サンプル患者データ入り）として即座に動作します。

### 方法2: ローカルサーバー起動（PWA確認用・Node不要）
```powershell
powershell -ExecutionPolicy Bypass -File .\start-local.ps1
```
ブラウザで `http://localhost:8080/` を開きます。

---

## Firebase へのデプロイ手順

1. [Firebase Console](https://console.firebase.google.com/) でプロジェクトを作成し、以下を有効化します。
   - **Firestore Database**（本番モードで作成）
   - **Webアプリ**を追加して `firebaseConfig` を取得
2. `.firebaserc.example` を `.firebaserc` にコピーし、`your-firebase-project-id` を実際のプロジェクトIDに変更します。
3. `public/firebase-config.js` に取得した `firebaseConfig` を設定します（アプリ内の ⚙️ 設定画面から入力することも可能です）。
4. Node.js がある環境で Firebase CLI を使ってデプロイします：
   ```bash
   npm install -g firebase-tools
   firebase login
   firebase deploy --only hosting,firestore:rules
   ```
5. 初回起動後、⚙️ 設定画面の「**共有URLをコピー**」で `?key=...` 付きの非公開URLをスマホ・PCそれぞれで開き、ブックマークまたはホーム画面に追加してください。
   - 既存ローカルデータをクラウドに移す場合は、⚙️ 設定画面の「**ローカルデータをアップロード**」を押してください。

> **セキュリティ・運用上の注意**
> - 本アプリは要件に従い「ログイン不要・非公開URL共有」で設計されています（検索エンジン除外ヘッダー `noindex, nofollow`、Firestoreのルート一覧取得禁止、16文字以上のワークスペースキー必須ルールを設定済み）。
> - URLが第三者に漏れた場合の閲覧・改ざんリスクを抑えるため、**認証なしのクラウドデータベースには実名・診察券番号などの個人を特定できる情報（PII）を保存せず、病室番号やイニシャル・匿名ID等の運用を推奨します。**
