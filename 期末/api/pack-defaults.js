/**
 * api/pack-defaults.js
 *
 * 系統內建預設內容包清單（比照 api/game-defaults.js）
 * 伺服器啟動時由 api/packs.js 的 syncSystemPacks() 自動同步至 data/packs.db；
 * 當資料庫尚無該 id 或資料庫中的 version 小於此設定檔時，將以設定檔覆寫。
 * 注意：此處僅收錄公開教學首頁標題與網址，不複製外部教材內容。
 */
const DEFAULT_PACKS = [
  {
    id: 'sys_w3schools',
    version: 1,
    name: 'W3Schools 教學',
    description: '收錄 W3Schools 常用網頁前端、後端、資料庫與版本控制官方教學首頁連結，適合入門查閱與系統學習。',
    items: [
      {
        id: 'pi_w3_html',
        kind: 'link',
        title: 'W3Schools HTML 教學',
        url: 'https://www.w3schools.com/html/',
        source: '',
        sourceId: '',
        cover: ''
      },
      {
        id: 'pi_w3_css',
        kind: 'link',
        title: 'W3Schools CSS 教學',
        url: 'https://www.w3schools.com/css/',
        source: '',
        sourceId: '',
        cover: ''
      },
      {
        id: 'pi_w3_js',
        kind: 'link',
        title: 'W3Schools JavaScript 教學',
        url: 'https://www.w3schools.com/js/',
        source: '',
        sourceId: '',
        cover: ''
      },
      {
        id: 'pi_w3_vue',
        kind: 'link',
        title: 'W3Schools Vue.js 教學',
        url: 'https://www.w3schools.com/vue/',
        source: '',
        sourceId: '',
        cover: ''
      },
      {
        id: 'pi_w3_nodejs',
        kind: 'link',
        title: 'W3Schools Node.js 教學',
        url: 'https://www.w3schools.com/nodejs/',
        source: '',
        sourceId: '',
        cover: ''
      },
      {
        id: 'pi_w3_sql',
        kind: 'link',
        title: 'W3Schools SQL 教學',
        url: 'https://www.w3schools.com/sql/',
        source: '',
        sourceId: '',
        cover: ''
      },
      {
        id: 'pi_w3_python',
        kind: 'link',
        title: 'W3Schools Python 教學',
        url: 'https://www.w3schools.com/python/',
        source: '',
        sourceId: '',
        cover: ''
      },
      {
        id: 'pi_w3_git',
        kind: 'link',
        title: 'W3Schools Git 教學',
        url: 'https://www.w3schools.com/git/',
        source: '',
        sourceId: '',
        cover: ''
      },
      {
        id: 'pi_w3_json',
        kind: 'link',
        title: 'W3Schools JSON 教學',
        url: 'https://www.w3schools.com/js/js_json.asp',
        source: '',
        sourceId: '',
        cover: ''
      },
      {
        id: 'pi_w3_regexp',
        kind: 'link',
        title: 'W3Schools JavaScript 正規表示式教學',
        url: 'https://www.w3schools.com/js/js_regexp.asp',
        source: '',
        sourceId: '',
        cover: ''
      },
      {
        id: 'pi_w3_bootstrap5',
        kind: 'link',
        title: 'W3Schools Bootstrap 5 教學',
        url: 'https://www.w3schools.com/bootstrap5/',
        source: '',
        sourceId: '',
        cover: ''
      },
      {
        id: 'pi_w3_typescript',
        kind: 'link',
        title: 'W3Schools TypeScript 教學',
        url: 'https://www.w3schools.com/typescript/',
        source: '',
        sourceId: '',
        cover: ''
      }
    ]
  }
];

module.exports = DEFAULT_PACKS;
