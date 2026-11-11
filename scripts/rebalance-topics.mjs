/**
 * Rebalance the vocabulary dataset.
 *
 *   node scripts/rebalance-topics.mjs [--write]
 *
 * - Derives `posClass` from the messy `partOfSpeech` strings so the session
 *   filters can group words into noun / verb / adjective / adverb / other.
 * - Moves `general` words into the topic they actually belong to using a
 *   curated keyword table (Vietnamese meaning + English surface forms).
 * - Tops up every topic that has fewer than TARGET words so no topic looks
 *   empty in the UI.
 */
import fs from "node:fs/promises";

const WRITE = process.argv.includes("--write");
const TARGET = 12;
const CAP = 420;
const WORDS_PATH = "scripts/data/words.json";

const posMap = (raw) => {
  const value = String(raw ?? "").toLowerCase();
  if (value.includes("pronoun") || value.includes("đại từ")) return "other";
  if (value.includes("danh từ") || value.includes("noun")) return "noun";
  if (value.includes("tính từ") || value.includes("adjective")) return "adjective";
  if (value.includes("phó từ") || value.includes("adverb") || value.includes("adv")) return "adverb";
  if (value.includes("động từ") || value.includes("verb")) return "verb";
  return "other";
};

/**
 * Curated phrase table: every entry is a full word or phrase so partial
 * syllables (`chồng` in “chồng chất”, `kịch` in “kịch tính”) cannot match.
 * Narrow topics are listed before broad ones so ties resolve to the specific one.
 */
const RULES = {
  nutrition: ["dinh dưỡng", "khẩu phần", "chế độ ăn", "vitamin", "calo", "chất đạm", "chất xơ"],
  fitness: ["tập luyện", "sức bền", "thể dục", "cơ bắp", "thể hình", "bài tập thể lực"],
  "mental-health": ["sức khỏe tâm thần", "căng thẳng", "trị liệu tâm lý", "tâm lý", "lo âu", "trầm cảm"],
  diseases: ["bệnh tật", "triệu chứng", "lây nhiễm", "vi rút", "ung thư", "dịch bệnh", "mắc bệnh"],
  hygiene: ["vệ sinh", "khử trùng", "diệt khuẩn", "sạch sẽ", "rửa tay", "tiệt trùng"],
  "unhealthy-habits": ["nghiện", "hút thuốc", "lười vận động", "ăn uống kém", "rượu bia", "thức khuya", "thói quen xấu"],
  "staying-healthy": ["miễn dịch", "chăm sóc bản thân", "lối sống lành mạnh", "giữ dáng", "sức đề kháng"],
  health: ["sức khỏe", "bác sĩ", "bệnh viện", "khám bệnh", "điều trị", "thuốc men", "phòng bệnh"],
  body: ["cơ thể", "bộ phận cơ thể", "xương", "cơ quan nội tạng", "tuần hoàn", "hô hấp", "tiêu hóa"],
  pollution: ["ô nhiễm", "chất thải", "khí thải", "rác thải", "nước thải", "độc hại"],
  "climate-change": ["biến đổi khí hậu", "nóng lên toàn cầu", "phát thải", "hiệu ứng nhà kính", "thích ứng khí hậu"],
  "natural-disasters": ["động đất", "lũ lụt", "sơ tán", "thiên tai", "hạn hán", "sạt lở", "núi lửa", "sóng thần"],
  wildlife: ["hoang dã", "tuyệt chủng", "săn mồi", "loài nguy cấp", "bảo tồn động vật"],
  "green-revolution": ["nông nghiệp", "thủy lợi", "năng suất cây trồng", "giống lúa", "phân bón", "mùa màng", "thu hoạch"],
  "human-impact": ["khai thác", "dấu chân sinh thái", "tác động của con người", "phá rừng", "khai mỏ", "đánh cá quá mức"],
  plants: ["thực vật", "cây cối", "loài hoa", "hạt giống", "rễ cây", "quang hợp"],
  animals: ["động vật", "con vật", "vật nuôi", "chim chóc", "côn trùng", "động vật có vú", "bò sát"],
  nature: ["thiên nhiên", "ngọn núi", "bờ biển", "khu rừng", "thời tiết", "phong cảnh", "hệ sinh thái"],
  environment: ["môi trường", "bảo tồn", "tài nguyên thiên nhiên", "sinh thái", "khí hậu"],
  "student-life": ["sinh viên", "ký túc xá", "câu lạc bộ", "bạn học", "đời sống sinh viên"],
  exams: ["kỳ thi", "ôn tập", "giám thị", "điểm số", "bài kiểm tra", "thi cử", "phòng thi", "chấm thi"],
  university: ["đại học", "tuyển sinh", "học phí", "giảng đường", "cao đẳng", "giáo sư", "bằng cấp"],
  academic: ["học thuật", "luận văn", "nghiên cứu", "học giả", "giả thuyết", "trích dẫn"],
  education: ["giáo dục", "học sinh", "giáo viên", "bài học", "trường học", "dạy học", "lớp học"],
  "food-industry": ["chế biến thực phẩm", "đóng gói", "an toàn thực phẩm", "công nghiệp thực phẩm", "bảo quản"],
  "the-arts": ["mỹ thuật", "hội họa", "điêu khắc", "triển lãm nghệ thuật", "sân khấu", "buổi biểu diễn", "vở kịch", "dàn nhạc", "bức tranh", "nghệ sĩ"],
  art: ["nghệ thuật", "tác phẩm", "âm nhạc", "văn học", "nhà thơ", "bài thơ", "sáng tác"],
  design: ["thiết kế", "nguyên mẫu", "thẩm mỹ", "kiểu dáng", "bố cục", "phông chữ"],
  architecture: ["kiến trúc", "công trình", "mặt tiền", "quy hoạch đô thị", "tòa nhà"],
  construction: ["xây dựng", "vật liệu xây dựng", "giàn giáo", "cải tạo", "xi măng", "viên gạch", "công trường"],
  museums: ["bảo tàng", "cổ vật", "trưng bày", "trùng tu", "hiện vật"],
  history: ["lịch sử", "triều đại", "khảo cổ", "cổ đại", "di tích"],
  time: ["thời gian", "thời kỳ", "tần suất", "hạn chót", "thời hạn", "lịch trình", "đồng hồ"],
  press: ["báo chí", "tòa soạn", "tiêu đề", "phóng viên", "tự do báo chí", "ấn phẩm"],
  marketing: ["tiếp thị", "thương hiệu", "chiến dịch quảng cáo", "khách hàng mục tiêu", "khuyến mãi"],
  media: ["truyền thông", "tin tức", "dư luận", "truyền hình", "mạng xã hội", "quảng cáo"],
  celebrities: ["nổi tiếng", "danh vọng", "người nổi tiếng", "từ thiện", "người hâm mộ", "tin đồn"],
  language: ["ngôn ngữ", "thành ngữ", "phương ngữ", "từ nguyên", "ngữ pháp", "tiếng lóng", "phát âm"],
  communication: ["giao tiếp", "trò chuyện", "thuyết phục", "lắng nghe", "hội thoại", "tranh luận", "thông điệp"],
  employment: ["hợp đồng lao động", "phúc lợi", "tiền lương", "sa thải", "người lao động", "thất nghiệp", "bảo hiểm xã hội"],
  jobs: ["tuyển dụng", "nghề nghiệp", "thăng tiến", "sự nghiệp", "ứng viên", "phỏng vấn xin việc", "việc làm"],
  workplace: ["văn phòng", "đồng nghiệp", "cấp trên", "quản lý nhân sự", "cuộc họp", "sếp", "nơi làm việc"],
  work: ["công việc", "nhiệm vụ", "kỹ năng làm việc", "bận rộn", "nhiệm kỳ"],
  urbanisation: ["đô thị hóa", "thành phố lớn", "hạ tầng", "di dân", "khu ổ chuột"],
  "rural-life": ["nông thôn", "làng quê", "mùa vụ", "đồng ruộng", "nông dân"],
  housing: ["thuê nhà", "thế chấp", "giá nhà", "nhà ở", "tiền thuê", "chủ nhà"],
  home: ["đồ đạc", "nội thất", "phòng khách", "nhà bếp", "tiện nghi", "đồ gia dụng"],
  clothes: ["quần áo", "trang phục", "chất liệu vải", "thời trang", "may mặc"],
  shopping: ["mua sắm", "giá cả", "khuyến mãi", "tiêu dùng", "cửa hàng", "hóa đơn"],
  food: ["món ăn", "thực phẩm", "nấu ăn", "hương vị", "gia vị", "bữa ăn", "nhà hàng", "đầu bếp"],
  travel: ["du lịch", "chuyến đi", "khách sạn", "hành lý", "vé máy bay", "kỳ nghỉ", "tham quan", "hướng dẫn viên"],
  traffic: ["giao thông", "kẹt xe", "ùn tắc", "làn đường", "đèn giao thông", "tai nạn giao thông"],
  transport: ["vận tải", "phương tiện", "tuyến đường", "đi lại", "tàu hỏa", "xe buýt", "hành khách"],
  law: ["pháp luật", "luật lệ", "hợp đồng", "trách nhiệm pháp lý", "vi phạm pháp luật", "bộ luật"],
  courts: ["tòa án", "xét xử", "bồi thẩm", "phán quyết", "phiên tòa", "thẩm phán"],
  crime: ["tội phạm", "trộm cắp", "lừa đảo", "cảnh sát", "giám sát", "bắt giữ", "phạm tội"],
  government: ["chính phủ", "chính sách", "bầu cử", "ngoại giao", "quốc hội", "bộ trưởng"],
  society: ["xã hội", "cộng đồng", "bất bình đẳng", "phân tầng xã hội", "dân cư"],
  culture: ["văn hóa", "truyền thống", "lễ hội", "bản sắc", "phong tục", "tín ngưỡng"],
  emotions: ["cảm xúc", "vui mừng", "buồn bã", "tức giận", "lo lắng", "sợ hãi", "hạnh phúc", "đồng cảm"],
  people: ["tính cách", "ngoại hình", "hành vi", "thái độ", "đặc điểm", "con người"],
  family: ["gia đình", "cha mẹ", "con cái", "hôn nhân", "nuôi dạy", "ly hôn", "kết hôn", "vợ chồng", "anh chị em"],
  sports: ["thể thao", "thi đấu", "huấn luyện viên", "trận đấu", "vận động viên", "bóng đá", "huy chương"],
  technology: ["công nghệ", "máy tính", "phần mềm", "điện thoại", "mạng internet", "dữ liệu", "kỹ thuật số", "thuật toán"],
  science: ["khoa học", "thí nghiệm", "phân tử", "nguyên tử", "vật lý", "hóa học", "sinh học"],
  business: ["kinh doanh", "công ty", "thương vụ", "khởi nghiệp", "lợi nhuận", "đối tác", "cổ đông", "doanh nghiệp"],
  economy: ["kinh tế", "lạm phát", "đầu tư", "thị trường chứng khoán", "ngân hàng", "tài chính", "tiền tệ", "ngân sách"],
  population: ["dân số", "di cư", "tuổi thọ", "mật độ dân số", "bùng nổ dân số"],
  "developing-world": ["viện trợ", "sinh kế", "nghèo đói", "thiếu thốn", "chậm phát triển", "nước nghèo"],
  "personal-life": ["mục tiêu cá nhân", "cân bằng cuộc sống", "sở thích", "phát triển bản thân"],
  lifestyle: ["lối sống", "thư giãn", "tối giản", "giải trí"],
  "modern-world": ["toàn cầu hóa", "thế giới hiện đại", "thời đại số"],
  industrialisation: ["công nghiệp hóa", "nhà máy", "sản xuất hàng loạt", "dây chuyền sản xuất"],
  daily: ["hằng ngày", "thường ngày", "thói quen", "sinh hoạt", "buổi sáng", "thức dậy", "nếp sống"],
  space: ["vũ trụ", "vệ tinh", "phi hành gia", "tàu vũ trụ", "thám hiểm không gian", "quỹ đạo", "sao Hỏa", "mặt trăng"],
  universe: ["hành tinh", "thiên hà", "vật lý thiên văn", "ngôi sao", "hố đen", "vụ nổ lớn", "thiên thạch"],
};

const SOFT = {
  "the-arts": ["nhạc cụ", "điệu múa"],
  "staying-healthy": ["khỏe mạnh", "rèn luyện"],
  "human-impact": ["môi sinh"],
  hygiene: ["khuẩn"],
  "green-revolution": ["cây trồng"],
  "modern-world": ["toàn cầu"],
  space: ["tên lửa"],
  universe: ["thiên thể"],
  exams: ["điểm thi"],
  celebrities: ["người nổi tiếng"],
  "developing-world": ["nghèo"],
};

const normalise = (value) =>
  String(value ?? "")
    .normalize("NFC")
    .toLowerCase();

/** English surface forms, used so plain words such as “telescope” find a home. */
const TERMS = {
  space: ["rocket", "telescope", "orbit", "astronaut", "satellite", "cosmos", "lunar", "solar", "asteroid", "spacecraft", "spaceship"],
  universe: ["planet", "galaxy", "cosmos", "astronom", "universe", "comet", "meteor", "constellation"],
  museums: ["museum", "exhibit", "curator", "sculpture", "relic", "excavate", "artefact", "artifact", "heritage", "gallery"],
  "the-arts": ["artist", "ballet", "orchestra", "theatre", "theater", "opera", "drama", "painting", "sculpture", "concert", "artistic"],
  hygiene: ["hygiene", "sanitary", "sanitation", "germ", "bacteria", "sterile", "disinfect", "antiseptic"],
  nutrition: ["nutrition", "nutrient", "vitamin", "mineral", "calorie", "diet", "protein", "metabolism", "malnutrition"],
  "staying-healthy": ["immun", "fitness", "exercise", "wellness", "stamina", "inoculation"],
  "green-revolution": ["agricultur", "irrigation", "crop", "harvest", "pesticide", "fertiliser", "fertilizer", "monoculture"],
  "human-impact": ["deforest", "mining", "ecolog", "overfish", "exploit", "emission"],
  "modern-world": ["globalis", "globaliz", "technolog", "digital", "interconnect"],
  "student-life": ["dormitory", "campus", "extracurricular", "tuition", "undergraduate"],
  exams: ["exam", "invigilator", "revision", "cheat", "grader"],
  housing: ["housing", "rent", "mortgage", "tenant", "landlord", "residence", "mansion", "dwelling"],
  celebrities: ["celebrity", "fame", "paparazzi", "gossip", "glamour", "idol", "renown", "adulation"],
  "developing-world": ["poverty", "famine", "livelihood", "deprivation", "malnutrition", "destitute"],
};

const TERM_RULES = Object.entries(TERMS);

function tokensOf(word) {
  return String(word.word ?? "")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
}

function termBonus(topic, tokens) {
  const rule = TERM_RULES.find(([key]) => key === topic);
  if (!rule) return 0;
  let hits = 0;
  for (const term of rule[1]) {
    if (tokens.some((token) => token === term || (term.length >= 5 && token.startsWith(term)))) hits += 1;
  }
  return Math.min(hits, 2) * 2;
}

const compile = (phrases, weight) =>
  phrases.map((phrase) => ({
    weight,
    regex: new RegExp(`(?<![\\p{L}\\p{N}])${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u"),
  }));

const MATCHERS = Object.entries(RULES).map(([topic, phrases]) => ({
  topic,
  hard: compile(phrases, 2),
  soft: compile(SOFT[topic] ?? [], 1),
}));

function scoreTopic(matchers, text) {
  let score = 0;
  for (const matcher of matchers) if (matcher.regex.test(text)) score += matcher.weight;
  return score;
}

function textOf(word) {
  return normalise(
    [word.word, word.meaning, word.example, ...(word.collocations ?? []), ...(word.synonyms ?? [])].join(" | ")
  );
}

function scoreFor(entry, text, tokens) {
  return scoreTopic(entry.hard, text) + scoreTopic(entry.soft, text) + termBonus(entry.topic, tokens);
}

function bestTopic(word) {
  const text = textOf(word);
  const tokens = tokensOf(word);
  let best = null;
  let bestScore = 0;
  for (const entry of MATCHERS) {
    const score = scoreFor(entry, text, tokens);
    if (score > bestScore) {
      bestScore = score;
      best = entry.topic;
    }
  }
  return { topic: best, score: bestScore };
}

/**
 * Topics that are too small in the source data borrow words from a related
 * topic instead of being padded with unrelated leftovers.
 */
const DONORS = {
  "the-arts": ["art", "culture"],
  "staying-healthy": ["health", "fitness", "nutrition"],
  "human-impact": ["environment", "pollution", "nature"],
  hygiene: ["health", "diseases"],
  "green-revolution": ["nature", "plants", "environment"],
  "modern-world": ["society", "technology"],
  space: ["science", "universe"],
  universe: ["science", "space"],
  museums: ["history", "art", "architecture", "culture"],
  "student-life": ["education", "university", "academic"],
  exams: ["education", "academic", "university"],
  housing: ["home", "urbanisation", "architecture"],
  nutrition: ["food", "health", "fitness"],
  celebrities: ["media", "press", "culture"],
  "developing-world": ["society", "population", "economy", "government"],
  jobs: ["work", "employment", "workplace"],
  employment: ["jobs", "work", "economy"],
  "food-industry": ["food", "business", "agriculture"],
  industrialisation: ["business", "economy", "technology", "work"],
  "unhealthy-habits": ["health", "lifestyle", "mental-health"],
  "rural-life": ["nature", "society", "green-revolution"],
};

const LEVEL_RANK = { A1: 0, A2: 1, B1: 2, B2: 3, C1: 4, C2: 5 };

/** Topic keys declared in the UI, including ones the dataset never filled. */
async function topicKeys() {
  const src = await fs.readFile("src/data/topics.ts", "utf8");
  const keys = [];
  for (const line of src.split(/\r?\n/)) {
    const match = line.trim().match(/^\["([a-z0-9-]+)"/);
    if (match) keys.push(match[1]);
  }
  return keys;
}

/** original topics live in words-base.json plus extra-vocab.txt */
async function restoreOriginalTopics(words) {
  const base = JSON.parse(await fs.readFile("scripts/data/words-base.json", "utf8"));
  const original = new Map();
  for (const word of base) if (!original.has(word.id)) original.set(word.id, word.topic);

  const extra = await fs.readFile("scripts/data/extra-vocab.txt", "utf8");
  for (const line of extra.split(/\r?\n/)) {
    if (!line || line.startsWith("#")) continue;
    const parts = line.split("|");
    if (parts.length < 5) continue;
    const id = parts[0].trim();
    if (!original.has(id)) original.set(id, parts[4].trim());
  }

  let restored = 0;
  for (const word of words) {
    const topic = original.get(word.id);
    if (topic && topic !== word.topic) {
      word.topic = topic;
      restored += 1;
    }
  }
  console.log("restored original topics", restored);
}

const words = JSON.parse(await fs.readFile(WORDS_PATH, "utf8"));

await restoreOriginalTopics(words);
for (const word of words) word.posClass = posMap(word.partOfSpeech);

const counts = {};
for (const word of words) counts[word.topic] = (counts[word.topic] ?? 0) + 1;
for (const key of await topicKeys()) counts[key] = counts[key] ?? 0;
const before = { ...counts };

// Pass 1: move `general` words to the topic their meaning clearly belongs to.
const general = words.filter((word) => word.topic === "general");
const scored = general
  .map((word) => ({ word, ...bestTopic(word) }))
  .filter((entry) => entry.topic && entry.score >= 2)
  .sort((a, b) => b.score - a.score);

const moved = {};
const samples = [];
for (const entry of scored) {
  const target = entry.topic;
  if ((counts[target] ?? 0) >= CAP) continue;
  counts.general -= 1;
  counts[target] = (counts[target] ?? 0) + 1;
  entry.word.topic = target;
  moved[target] = (moved[target] ?? 0) + 1;
  if (samples.length < 30) samples.push(`${entry.word.word} -> ${target} (${entry.score})`);
}

// Pass 2: topics still short borrow the closest words from a sibling topic.
const shortTopics = Object.entries(counts)
  .filter(([topic, count]) => topic !== "general" && count < TARGET)
  .sort((a, b) => a[1] - b[1]);

for (const [topic] of shortTopics) {
  const entry = MATCHERS.find((matcher) => matcher.topic === topic);
  const donors = DONORS[topic] ?? [];
  const pool = words
    .filter((word) => donors.includes(word.topic))
    // Function words and one-word glosses never read as topic vocabulary.
    .filter((word) => word.posClass !== "other" && String(word.meaning ?? "").length >= 15)
    .map((word) => ({ word, score: entry ? scoreFor(entry, textOf(word), tokensOf(word)) : 0 }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        // Among equally relevant words prefer the B1–B2 range over obscure C2 picks.
        Math.abs((LEVEL_RANK[a.word.level] ?? 9) - 2) - Math.abs((LEVEL_RANK[b.word.level] ?? 9) - 2)
    );

  for (const { word } of pool) {
    if (counts[topic] >= TARGET) break;
    const donor = word.topic;
    const floor = Math.max(TARGET, Math.floor((before[donor] ?? 0) * 0.5));
    if ((counts[donor] ?? 0) <= floor) continue;
    counts[donor] -= 1;
    counts[topic] += 1;
    word.topic = topic;
    moved[topic] = (moved[topic] ?? 0) + 1;
  }
}

const after = Object.entries(counts).sort((a, b) => a[1] - b[1]);

console.log("moved total", Object.values(moved).reduce((sum, n) => sum + n, 0));
console.log("per topic", JSON.stringify(Object.entries(moved).sort((a, b) => b[1] - a[1])));
console.log("samples\n" + samples.join("\n"));
console.log("before general", before.general, "after general", counts.general);
console.log("smallest after", after.slice(0, 12).map(([key, n]) => `${key}:${n}`).join(" "));
console.log("under target", after.filter(([key, n]) => key !== "general" && n < TARGET).map(([key, n]) => `${key}:${n}`));

if (WRITE) {
  await fs.writeFile(WORDS_PATH, `${JSON.stringify(words, null, 2)}\n`, "utf8");
  console.log("written", WORDS_PATH);
}
