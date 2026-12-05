// 商店目錄與場景常數：伺服器驗證用，也會整份送給前端
const ITEMS = {
  // 上衣
  shirt_blue: { name: '藍色上衣', type: 'shirt', price: 0 },
  shirt_red: { name: '紅色上衣', type: 'shirt', price: 30 },
  shirt_green: { name: '綠色上衣', type: 'shirt', price: 30 },
  shirt_yellow: { name: '黃色上衣', type: 'shirt', price: 30 },
  shirt_purple: { name: '紫色上衣', type: 'shirt', price: 40 },
  shirt_black: { name: '黑色上衣', type: 'shirt', price: 40 },
  shirt_stripe: { name: '條紋衫', type: 'shirt', price: 50 },
  shirt_pink: { name: '粉紅帽T', type: 'shirt', price: 60 },
  shirt_hoodie: { name: '灰色帽T', type: 'shirt', price: 60 },
  shirt_sweater: { name: '針織毛衣', type: 'shirt', price: 70 },
  shirt_jersey: { name: '球衣', type: 'shirt', price: 70 },
  shirt_overall: { name: '吊帶褲', type: 'shirt', price: 80 },
  shirt_sailor: { name: '水手服', type: 'shirt', price: 90 },
  shirt_lab: { name: '實驗白袍', type: 'shirt', price: 90 },
  shirt_dress: { name: '洋裝', type: 'shirt', price: 100 },
  shirt_suit: { name: '西裝', type: 'shirt', price: 120 },
  // 睡衣
  shirt_pj_blue: { name: '條紋睡衣', type: 'shirt', price: 60 },
  shirt_pj_pink: { name: '點點睡衣', type: 'shirt', price: 60 },
  shirt_robe: { name: '浴袍', type: 'shirt', price: 80 },
  shirt_pj_bear: { name: '小熊連身睡衣', type: 'shirt', price: 120 },
  // 頭飾
  hat_eyemask: { name: '眼罩', type: 'hat', price: 40 },
  hat_nightcap: { name: '睡帽', type: 'hat', price: 50 },
  hat_cap: { name: '棒球帽', type: 'hat', price: 60 },
  hat_bow: { name: '蝴蝶結', type: 'hat', price: 70 },
  hat_beanie: { name: '毛帽', type: 'hat', price: 80 },
  hat_straw: { name: '草帽', type: 'hat', price: 90 },
  hat_phones: { name: '耳機', type: 'hat', price: 120 },
  hat_cat: { name: '貓耳', type: 'hat', price: 150 },
  hat_grad: { name: '學士帽', type: 'hat', price: 200 },
  hat_crown: { name: '皇冠', type: 'hat', price: 500 },
  // 眼鏡
  glasses_round: { name: '圓框眼鏡', type: 'glasses', price: 50 },
  glasses_sun: { name: '墨鏡', type: 'glasses', price: 90 },
  // 家具（會擋路）。len: 2 代表佔兩格（往畫面左下方延伸）
  cactus: { name: '仙人掌', type: 'furn', price: 30 },
  plant: { name: '盆栽', type: 'furn', price: 40 },
  fern: { name: '蕨類盆栽', type: 'furn', price: 45 },
  coatrack: { name: '衣帽架', type: 'furn', price: 60 },
  lamp: { name: '立燈', type: 'furn', price: 60 },
  monstera: { name: '龜背芋', type: 'furn', price: 70 },
  table: { name: '小茶几', type: 'furn', price: 70 },
  nightstand: { name: '床頭櫃', type: 'furn', price: 80 },
  beanbag: { name: '懶骨頭', type: 'furn', price: 90 },
  heater: { name: '暖爐', type: 'furn', price: 90 },
  mirror: { name: '立鏡', type: 'furn', price: 90 },
  easel: { name: '畫架', type: 'furn', price: 100 },
  guitar: { name: '吉他', type: 'furn', price: 110 },
  bookshelf: { name: '書櫃', type: 'furn', price: 120 },
  fridge: { name: '小冰箱', type: 'furn', price: 150 },
  wardrobe: { name: '衣櫃', type: 'furn', price: 160 },
  xmastree: { name: '聖誕樹', type: 'furn', price: 160 },
  cattree: { name: '貓跳台', type: 'furn', price: 180 },
  sofa: { name: '單人沙發', type: 'furn', price: 180 },
  tv: { name: '電視櫃', type: 'furn', price: 200 },
  fishtank: { name: '魚缸', type: 'furn', price: 220 },
  couch: { name: '雙人沙發', type: 'furn', price: 240, len: 2 },
  bed: { name: '單人床', type: 'furn', price: 260, len: 2 },
  // 地毯與坐墊（可以踩）
  cushion: { name: '坐墊', type: 'rug', price: 30 },
  rug_teal: { name: '青綠地毯', type: 'rug', price: 50 },
  rug_pink: { name: '粉紅地毯', type: 'rug', price: 50 },
  rug_round: { name: '米色圓毯', type: 'rug', price: 60 },
  // 寵物
  hamster: { name: '倉鼠', type: 'pet', price: 150 },
  turtle: { name: '烏龜', type: 'pet', price: 180 },
  lizard: { name: '蜥蜴', type: 'pet', price: 200 },
  rabbit: { name: '兔子', type: 'pet', price: 220 },
  parrot: { name: '鸚鵡', type: 'pet', price: 260 },
  cat: { name: '灰貓', type: 'pet', price: 300 },
  cat_orange: { name: '橘貓', type: 'pet', price: 300 },
  cat_black: { name: '黑貓', type: 'pet', price: 300 },
  cat_white: { name: '白貓', type: 'pet', price: 320 },
  cat_siamese: { name: '暹羅貓', type: 'pet', price: 350 },
  dog: { name: '米克斯', type: 'pet', price: 300 },
  dog_shiba: { name: '柴犬', type: 'pet', price: 350 },
  dog_husky: { name: '哈士奇', type: 'pet', price: 350 },
  dog_poodle: { name: '貴賓狗', type: 'pet', price: 350 },
  // 牆面裝飾（只能掛在個人房間）
  poster: { name: '海報', type: 'wallitem', price: 40 },
  frame: { name: '植物畫', type: 'wallitem', price: 50 },
  frame2: { name: '色塊畫', type: 'wallitem', price: 50 },
  clock: { name: '時鐘', type: 'wallitem', price: 60 },
  hangplant: { name: '吊掛植栽', type: 'wallitem', price: 60 },
  shelf: { name: '層板', type: 'wallitem', price: 70 },
  lights: { name: '燈串', type: 'wallitem', price: 80 },
  window: { name: '窗戶', type: 'wallitem', price: 80 },
  // 地板
  floor_wood: { name: '木地板', type: 'floor', price: 0 },
  floor_cafe: { name: '咖啡廳地磚', type: 'floor', price: 0 },
  floor_tatami: { name: '榻榻米', type: 'floor', price: 150 },
  floor_pink: { name: '粉紅地毯地板', type: 'floor', price: 150 },
  floor_check: { name: '棋盤格地板', type: 'floor', price: 150 },
  // 牆壁
  wall_cream: { name: '奶油色牆', type: 'wall', price: 0 },
  wall_cafe: { name: '咖啡廳木牆', type: 'wall', price: 0 },
  wall_blue: { name: '天藍色牆', type: 'wall', price: 100 },
  wall_mint: { name: '薄荷綠牆', type: 'wall', price: 100 },
  wall_pink: { name: '櫻花粉牆', type: 'wall', price: 100 },
};

const SINGLE = ['shirt', 'hat', 'glasses', 'floor', 'wall']; // 只需買一次
const PLACEABLE = ['furn', 'rug', 'pet'];
const HAIR_STYLES = ['short', 'long', 'bob', 'pony', 'twin', 'bun', 'curly', 'spiky', 'mohawk'];
const EMOTES = ['heart', 'star', 'ok', 'sweat', 'zzz', 'question'];

// 魚缸裡可以養的魚
// hours：從吃飽到餓壞大約要幾小時（每隻魚買來時還會有一點個體差異）
const FISH = {
  goldfish: { name: '金魚', price: 20, hours: 16 },
  guppy: { name: '孔雀魚', price: 20, hours: 20 },
  shrimp: { name: '櫻花蝦', price: 30, hours: 36 },
  clown: { name: '小丑魚', price: 40, hours: 24 },
  betta: { name: '鬥魚', price: 50, hours: 30 },
  tang: { name: '藍倒吊', price: 60, hours: 18 },
  angel: { name: '神仙魚', price: 60, hours: 22 },
  puffer: { name: '河豚', price: 80, hours: 12 },
};
const FEED_PRICE = 1;  // 一顆飼料的價錢
const FEED_POWER = 34; // 一顆飼料能讓一隻魚的飢餓值下降多少
const MAX_FISH = 8;
// 可以照顧的植物。hours：水分從全滿到乾掉大約要幾小時
const PLANTS = { plant: { hours: 40 }, fern: { hours: 30 }, monstera: { hours: 48 }, cactus: { hours: 120 } };
const PLANT_STAGES = [0, 24, 72, 168]; // 累積多少「有水的小時數」進入下一個階段：幼苗、成長中、茂盛、開花
const FERT_PRICE = 5, FERT_DAYS = 5, BLOOM_REWARD = 15;
// 吧台可以泡的咖啡
const COFFEE = { pourover: { name: '手沖咖啡' }, latte: { name: '拿鐵' }, tea: { name: '熱茶' } };
const TEAS = { black: '紅茶', green: '綠茶', oolong: '烏龍茶' };
const BEANS = { light: '淺焙', medium: '中焙', dark: '深焙' };

// 公共區（咖啡廳）：5 張圓桌，沙發椅沿著格線和桌子對齊，一張在桌子後方（面向鏡頭）、一張在前方（背向鏡頭）
const pubTables = [{ x: 3, y: 4 }, { x: 7, y: 5 }, { x: 11, y: 6 }, { x: 4, y: 9 }, { x: 8, y: 10 }];
const pubSeats = [];
for (const t of pubTables) pubSeats.push({ x: t.x, y: t.y - 1, face: 'front' }, { x: t.x, y: t.y + 1, face: 'back' });
// 固定擺設：吧台沿著後方牆邊排成一列，正面朝向店內；其餘是綠植與小物
const pubDecor = [
  { i: 'counter_register', x: 10, y: 2 }, { i: 'counter_case', x: 11, y: 2 },
  { i: 'counter_machine', x: 12, y: 2 }, { i: 'counter_plain', x: 13, y: 2 },
  { i: 'fern', x: 9, y: 2 }, { i: 'monstera', x: 14, y: 4 }, { i: 'bookshelf', x: 14, y: 5 }, { i: 'lamp', x: 14, y: 8 },
  { i: 'monstera', x: 0, y: 14 }, { i: 'fern', x: 14, y: 14 }, { i: 'signboard', x: 1, y: 11 }, { i: 'fishtank', x: 14, y: 10 },
];

const DOOR_POS = [1, 3, 5, 7, 9];
const tiles = list => list.map(d => `${d.x},${d.y}`);
const WORLD = {
  maxMembers: 10,
  doorPos: DOOR_POS, // slot 0-4 在右上牆（gy=0 那側），slot 5-9 在左上牆（gx=0 那側）
  public: {
    w: 15, h: 15, tables: pubTables, seats: pubSeats, turntable: { x: 14, y: 1 }, decor: pubDecor,
    coffee: { x: 12, y: 3 }, // 站在咖啡機前面這格可以泡咖啡
    // 牆面裝飾：side A 是右上牆（pos 為 gx），side B 是左上牆（pos 為 gy），都掛在門與門之間
    wallDecor: [
      { i: 'frame', side: 'A', pos: 0 }, { i: 'shelf', side: 'A', pos: 2 }, { i: 'hangplant', side: 'A', pos: 4 }, { i: 'frame2', side: 'A', pos: 6 },
      { i: 'window', side: 'A', pos: 8 }, { i: 'lights', side: 'A', pos: 10 }, { i: 'menu', side: 'A', pos: 11 }, { i: 'shelf', side: 'A', pos: 12 },
      { i: 'lights', side: 'A', pos: 13 }, { i: 'clock', side: 'A', pos: 14 },
      { i: 'window', side: 'B', pos: 0 }, { i: 'hangplant', side: 'B', pos: 2 }, { i: 'frame2', side: 'B', pos: 4 }, { i: 'window', side: 'B', pos: 6 },
      { i: 'shelf', side: 'B', pos: 8 }, { i: 'frame', side: 'B', pos: 10 }, { i: 'window', side: 'B', pos: 11 }, { i: 'hangplant', side: 'B', pos: 12 },
      { i: 'frame2', side: 'B', pos: 13 }, { i: 'window', side: 'B', pos: 14 },
    ],
    reserved: [...tiles(pubTables), ...tiles(pubSeats), ...tiles(pubDecor),
      '14,1', '14,2', '10,1', '11,1', '12,1', '13,1', '12,3', ...DOOR_POS.map(p => `${p},0`), ...DOOR_POS.map(p => `0,${p}`)],
  },
  room: {
    w: 7, h: 7, defaultDesk: { x: 4, y: 1 }, door: { x: 0, y: 3 },
    reserved: ['0,3', '1,3'], // 門口；書桌和椅子的位置由每個房間自己的佈置決定
  },
};

const DEFAULT_AVATAR = { skin: 0, hair: 'short', hairColor: 0, shirt: 'shirt_blue', hat: null, glasses: null };
const DEFAULT_LAYOUT = { floor: 'floor_wood', wall: 'wall_cream', desk: { x: 4, y: 1 }, items: [] };
const DEFAULT_PUBLIC = { v: 5, floor: 'floor_cafe', wall: 'wall_cafe', items: [] };

module.exports = { ITEMS, SINGLE, PLACEABLE, HAIR_STYLES, EMOTES, FISH, MAX_FISH, FEED_PRICE, FEED_POWER, PLANTS, PLANT_STAGES, FERT_PRICE, FERT_DAYS, BLOOM_REWARD, COFFEE, BEANS, TEAS, WORLD, DEFAULT_AVATAR, DEFAULT_LAYOUT, DEFAULT_PUBLIC };
