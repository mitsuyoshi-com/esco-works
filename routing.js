const MODEL = {
  sol: 'gpt-6.2-sol', astra: 'gpt-6.3-astra',
  sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-4-5'
}
const names = { [MODEL.sol]:'Sol 6.2', [MODEL.astra]:'Astra 6.3', [MODEL.sonnet]:'Sonnet 5.5', [MODEL.haiku]:'Haiku 4.5' }
const allowed = new Set(['auto',...Object.values(MODEL)])
function selectModel(setting, text, mode, last) {
  const pick=(model,reason)=>({model,label:names[model],reason,auto:setting==='auto'})
  if(setting!=='auto')return pick(Object.hasOwn(names,setting)?setting:MODEL.sonnet,'設定で固定')
  const q=text.normalize('NFKC').trim().toLowerCase()
  const mark=q.match(/^(?:@|【|\[)?(astra(?:\s*6\.3)?|アストラ|sol(?:\s*6\.2)?|ソル|sonnet|ソネット|claude(?: code)?|クロード|haiku|ハイク)(?:\s*(?:で|に依頼|を使|:|】|\])|\s+)/)
  if(mark)return pick(/astra|アストラ/.test(mark[1])?MODEL.astra:/^sol|ソル/.test(mark[1])?MODEL.sol:/haiku|ハイク/.test(mark[1])?MODEL.haiku:MODEL.sonnet,'今回の指定')
  if(/ファイル:|フォルダ.{0,12}(整理|移動|分類|分け|片付|まとめ)|リネーム|名前を変更|仕分け|整理して|ファイルをまとめ|ファイル.{0,12}(移動|改名|削除|リネーム|結合)|マクロ|数式|ピボット|画像加工|pdf|スクリーンショット|添付|ダウンロード|アップロード|コマンド|powershell|\.xlsm\b|\.doc\b|\.xls\b|\.ppt\b/.test(q))return pick(MODEL.sonnet,'複雑なファイル・PC操作')
  if(/提案書|資料を作|報告書|企画を作|見積書|シミュレーション|試算|損益|利益率|集計|予測|設計|分析|スライド|プレゼン|企画書|プログラム|実装|デザイン|比較表|グラフ|計算/.test(q)){
    if(/(excel|xlsx|word|docx|pptx|パワーポイント|エクセル|ワード|グラフ|スライド|プレゼン)/.test(q)&&!/既存|書き換|置換|差し替|修正/.test(q))return pick(MODEL.sonnet,'Office資料の作成')
    return pick(MODEL.astra,'資料作成・分析・計算')
  }
  if(/契約|精査|レビュー|校正|要約|議事録|論点|規約|矛盾/.test(q)||q.length>3000)return pick(MODEL.sonnet,'長文の読解・精査')
  if(/excel|word|xlsx|docx|pptx|エクセル|パワーポイント|ワード/.test(q))return /置換|差し替|直して|修正|書き換/.test(q)?pick(MODEL.astra,'Office資料の修正'):pick(MODEL.sonnet,'Office資料の処理')
  if(/ブラウザ|chrome|サイト|https?:|ウェブ|web検索|検索して|ネットで/.test(q))return pick(MODEL.astra,'Web調査・操作')
  if(last&&Object.hasOwn(names,last)&&q.length<100&&/^(それ|その|さっき|続き|前の|同じ|もう少し|もう一度|はい|お願い|やり直|もっと|短く|長く|修正して)/.test(q))return pick(last,'直前の作業の続き')
  if(/メール|返信|下書き|あいさつ|挨拶|言い換え|翻訳/.test(q))return pick(MODEL.sol,'日常文書・返信案')
  if(mode==='files')return pick(MODEL.sonnet,'フォルダ整理')
  if(mode==='docs'||q.length>550)return pick(MODEL.astra,'資料作成・複合依頼')
  return pick(MODEL.sol,'日常の相談・短い依頼')
}
module.exports={selectModel,allowed,MODEL}
