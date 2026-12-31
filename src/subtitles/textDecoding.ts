/**
 * Turns the raw bytes of a subtitle file into text.
 *
 * Many Chinese SRT files are saved as Big5 (Traditional) or GBK/GB18030 (Simplified) or UTF-16 instead of
 * UTF-8, and nothing in the file says which. UTF-8 and UTF-16 can be recognized reliably; the older encodings
 * are told apart by which one produces the characters people actually write.
 */

const COMMON_SHARED =
  "的一是不了人我在有他中大上你到地出就分成可主生年同工也能下子行面方如前所本好然作其用道心去事公手小因者正才已己它此只最新想知再但那些天家什要和之自以多定法十三二四五六七八九很太真怎吧呢啊哦嗯喂喔呀哈媽的她女男孩死快等走吃喝看住把被比找用叫名字外回高明白日月水火木今早晚每位先相信友我是";
const COMMON_TRADITIONAL =
  "這個們來時會說對過後還沒為麼嗎開發現關問間見話讓給請謝誰應該從經將與無學國長東車電愛歡樂兩點種樣實際動機體頭聽讀寫覺認識記許設計錯難離題願風飛馬魚鳥龍貓黃綠紅藍銀錢門閃陽陰陳隊隨雖雙雲電響頁順須預顧顯驚驗髮鬥麗麥黨齊齒嗎媽爺嚇單喪嘗嚴圍園圓圖團執報場塊壞壓壯壽夠夢奪奮妳婦孫寧審寬寶專尋導將層屬島師帶幫幾庫廠廣廳張強彈歸當彥徹復愛態慣慮憶憂懷戰戲戶擇擊擔據換損搖搶撥擺擁攝敗敵數斷於晉書條榮構槍標樓權歲歷歸殺氣決沒況淚淨減測湯溫滅滿漢潔濟灣災炸為烏無煙熱燈燒爭爾牆狀獨獎獲環現產畢異療癢皺盤監盡眾確禮禍禿稱穩窮竊競筆節範築簡糧約級純紙細終組結絕絡統經綁維網緊線緣編練總績織繼續罰罷羅習聖聞聯聲職聽腦腳臉臺舉舊艦藝蘇蘭處號虧蟲術衛衝裝裡裏補複規視親觀計訂討訓託記訴診註評詞試詩該詳誠誤談調諒論諸諾證譯議護變豬貝負財貨責貴買費賀資賊賓賞賢賣質賭賴賺購贊贏趕跡踐車軍軟較載輔輕輛輝輪輯輸轉辦農連進遊運達違遙遞遠適遲選遺邊郵鄉醜醫釋針鈴銷鎖鎮鏡鐘鐵鑰長閉閒闆陣陸雜雞";
const COMMON_SIMPLIFIED =
  "这个们来时会说对过后还没为么吗开发现关问间见话让给请谢谁应该从经将与无学国长东车电爱欢乐两点种样实际动机体头听读写觉认识记许设计错难离题愿风飞马鱼鸟龙猫黄绿红蓝银钱门闪阳阴陈队随虽双云响页顺须预顾显惊验发斗丽麦党齐齿妈爷吓单丧尝严围园圆图团执报场块坏压壮寿够梦夺奋妇孙宁审宽宝专寻导层属岛师带帮几库厂广厅张强弹归当彻复态惯虑忆忧怀战戏户择击担据换损摇抢拨摆拥摄败敌数断于晋书条荣构枪标楼权岁历杀气决况泪净减测汤温灭满汉洁济湾灾炸乌烟热灯烧争尔墙状独奖获环产毕异疗痒皱盘监尽众确礼祸秃称稳穷窃竞笔节范筑简粮约级纯纸细终组结绝络统绑维网紧线缘编练总绩织继续罚罢罗习圣闻联声职脑脚脸台举旧舰艺苏兰处号亏虫术卫冲装里补规视亲观订讨训托诉诊注评词试诗详诚误谈调谅论诸诺证译议护变猪贝负财货责贵买费贺资贼宾赏贤卖质赌赖赚购赞赢赶迹践军软较载辅轻辆辉轮辑输转办农连进游运达违遥递远适迟选遗边邮乡丑医释针铃销锁镇镜钟铁钥闭闲板阵陆杂鸡";

const SHARED_SET = new Set(COMMON_SHARED);
const SIMPLIFIED_ALL = new Set(COMMON_SIMPLIFIED);
const TRADITIONAL_ALL = new Set(COMMON_TRADITIONAL);
const TRADITIONAL_ONLY = new Set([...COMMON_TRADITIONAL].filter((c) => !SIMPLIFIED_ALL.has(c)));
const SIMPLIFIED_ONLY = new Set([...COMMON_SIMPLIFIED].filter((c) => !TRADITIONAL_ALL.has(c)));
const COMMON_HANGUL = new Set("이다는가을를의에고하지니어나은도로사아기라해리자그시한대서만있거정수일게요네내너안");

function tryDecode(bytes: Uint8Array, encoding: string, fatal = false): string | null {
  try {
    return new TextDecoder(encoding, { fatal }).decode(bytes);
  } catch {
    return null;
  }
}

function looksLikeUtf16(bytes: Uint8Array): "utf-16le" | "utf-16be" | null {
  // Without a byte order mark, the digits and line breaks of the time lines still leave a zero in every other byte
  const n = Math.min(bytes.length, 4096);
  let even = 0;
  let odd = 0;
  for (let i = 0; i < n; i++) {
    if (bytes[i] !== 0) continue;
    if (i % 2 === 0) even++;
    else odd++;
  }
  if (even + odd < n * 0.1) return null;
  return odd >= even ? "utf-16le" : "utf-16be";
}

interface TextStats {
  nonAscii: number;
  bad: number;
  shared: number;
  traditional: number;
  simplified: number;
  hiragana: number;
  hangul: number;
}

function measure(text: string): TextStats {
  const s: TextStats = {
    nonAscii: 0, bad: 0, shared: 0, traditional: 0, simplified: 0, hiragana: 0, hangul: 0,
  };
  for (const ch of text) {
    const cp = ch.codePointAt(0) || 0;
    if (cp < 0x80) continue;
    s.nonAscii++;
    if (cp === 0xfffd || (cp >= 0xe000 && cp <= 0xf8ff) || (cp >= 0x80 && cp < 0xa0)) s.bad++;
    else if (cp >= 0x3041 && cp <= 0x3096) s.hiragana++;
    else if (COMMON_HANGUL.has(ch)) s.hangul++;
    else if (SHARED_SET.has(ch)) s.shared++;
    else if (TRADITIONAL_ONLY.has(ch)) s.traditional++;
    else if (SIMPLIFIED_ONLY.has(ch)) s.simplified++;
    else if (TRADITIONAL_ALL.has(ch)) s.shared++;
  }
  return s;
}

/** Share of the Big5 / GB2312 byte pairs that fall in the block each standard reserves for everyday characters. */
function everydayPairShare(bytes: Uint8Array, kind: "big5" | "gb"): number {
  let pairs = 0;
  let everyday = 0;
  for (let i = 0; i < bytes.length - 1; i++) {
    const lead = bytes[i];
    if (lead < 0x81) continue;
    const trail = bytes[++i];
    // Punctuation rows carry no information about the language
    if (kind === "big5" ? lead >= 0xa1 && lead <= 0xa3 : lead >= 0xa1 && lead <= 0xa9) continue;
    pairs++;
    if (kind === "big5") {
      if (lead >= 0xa4 && lead <= 0xc6 && ((trail >= 0x40 && trail <= 0x7e) || trail >= 0xa1)) everyday++;
    } else if (lead >= 0xb0 && lead <= 0xd7 && trail >= 0xa1) {
      everyday++;
    }
  }
  return pairs > 0 ? everyday / pairs : 0;
}

export function decodeSubtitleBytes(input: ArrayBuffer | Uint8Array | number[]): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length === 0) return "";

  if (bytes[0] === 0xff && bytes[1] === 0xfe) return tryDecode(bytes, "utf-16le") ?? "";
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return tryDecode(bytes, "utf-16be") ?? "";
  const utf16 = looksLikeUtf16(bytes);
  if (utf16) return tryDecode(bytes, utf16) ?? "";

  const strictUtf8 = tryDecode(bytes, "utf-8", true);
  if (strictUtf8 !== null) return strictUtf8;

  // A UTF-8 file with a few damaged bytes must stay UTF-8
  const looseUtf8 = tryDecode(bytes, "utf-8") ?? "";
  const utf8Stats = measure(looseUtf8);
  if (utf8Stats.nonAscii > 0 && utf8Stats.bad / utf8Stats.nonAscii < 0.1) return looseUtf8;

  const score = (encoding: string, kind: "big5" | "gb") => {
    const text = tryDecode(bytes, encoding);
    if (text === null) return { text: "", total: -1, bad: 1 };
    const s = measure(text);
    const n = Math.max(1, s.nonAscii);
    const known = (s.shared + s.traditional + s.simplified) / n;
    const bad = s.bad / n;
    // Simplified punctuation read as Big5 turns into bopomofo, which subtitles hardly ever contain
    const bopomofo = (text.match(/[\u3105-\u3129]/g)?.length ?? 0) / n;
    return { text, bad, total: known + 0.5 * everydayPairShare(bytes, kind) - 3 * bad - bopomofo };
  };
  const big5 = score("big5", "big5");
  const gb = score("gb18030", "gb");
  const chinese = big5.total >= gb.total ? big5 : gb;

  const japanese = tryDecode(bytes, "shift_jis") ?? "";
  const jp = measure(japanese);
  if (jp.bad === 0 && jp.hiragana / Math.max(1, jp.nonAscii) > 0.25) return japanese;
  const korean = tryDecode(bytes, "euc-kr") ?? "";
  const kr = measure(korean);
  if (kr.bad === 0 && kr.hangul / Math.max(1, kr.nonAscii) > 0.3) return korean;

  // Western text is mostly plain letters with a few accented ones
  let high = 0;
  let letters = 0;
  for (const b of bytes) {
    if (b >= 0x80) high++;
    else if ((b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a)) letters++;
  }
  const looksWestern = high / (high + letters) < 0.25 && chinese.total < 0.7;
  if (chinese.bad > 0.1 || chinese.total < 0.2 || looksWestern) {
    return tryDecode(bytes, "windows-1252") ?? looseUtf8;
  }
  return chinese.text;
}

/** "zh-Hant" / "zh-Hans" when the text is clearly Chinese, otherwise null. */
export function detectChineseScript(text: string): "zh-Hant" | "zh-Hans" | null {
  let hant = 0;
  let hans = 0;
  let han = 0;
  let kana = 0;
  for (const ch of text.length > 20000 ? text.slice(0, 20000) : text) {
    const cp = ch.codePointAt(0) || 0;
    if (cp >= 0x3041 && cp <= 0x30fa) kana++;
    else if (cp >= 0x3400 && cp <= 0x9fff) {
      han++;
      if (TRADITIONAL_ONLY.has(ch)) hant++;
      else if (SIMPLIFIED_ONLY.has(ch)) hans++;
    }
  }
  if (han < 2 || kana > han * 0.1) return null;
  return hans > hant ? "zh-Hans" : "zh-Hant";
}
