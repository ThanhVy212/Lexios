import IMAGE_MAP from "@/data/topic-images.json";
import type { Level } from "@/lib/types";

export type Language = "vi" | "en" | "zh";

export interface TopicInfo {
  key: string;
  vi: string;
  en: string;
  zh: string;
  descVi: string;
  descEn: string;
  descZh: string;
  color: string;
  gradient: string;
  image: string;
  /** Flat SVG icon from `public/assets/icons`, used for topic thumbnails. */
  icon: string;
}

const CLOUDINARY_TRANSFORM = "/upload/f_auto,q_auto,g_auto,c_fill,w_640,h_400/";

/** Resolve a Cloudinary (or local) topic illustration. */
export function topicImage(name: string) {
  const url = (IMAGE_MAP as Record<string, string>)[name];
  if (!url) return "";
  return url.includes("/upload/") ? url.replace("/upload/", CLOUDINARY_TRANSFORM) : url;
}

/** Topic key → file name (without extension) inside `public/assets/icons`. */
const ICON_FILES: Record<string, string> = {
  general: "general",
  daily: "daily_life",
  people: "human",
  family: "family",
  food: "food",
  travel: "travel",
  work: "work",
  workplace: "workplace",
  jobs: "career",
  employment: "job",
  business: "business",
  economy: "economics",
  technology: "technology",
  science: "science",
  education: "education",
  academic: "academic",
  university: "university",
  "student-life": "student",
  exams: "exam",
  health: "health",
  "staying-healthy": "health",
  "unhealthy-habits": "lifestyle",
  nutrition: "nutrition",
  fitness: "sport",
  "mental-health": "mental_health",
  diseases: "disease",
  hygiene: "hygiene",
  emotions: "emotions",
  body: "body",
  nature: "nature",
  environment: "environment",
  pollution: "pollution",
  "climate-change": "climate",
  "natural-disasters": "natural_disasters",
  wildlife: "wildlife",
  animals: "animals",
  plants: "plants",
  "green-revolution": "green-revolution",
  "human-impact": "human-impact",
  society: "society",
  culture: "culture",
  art: "art",
  "the-arts": "fine-arts",
  design: "design",
  architecture: "architecture",
  construction: "construction",
  museums: "museum",
  history: "history",
  time: "time",
  communication: "communication",
  language: "language",
  media: "media",
  press: "journalism",
  marketing: "marketing",
  celebrities: "celebrities",
  shopping: "shopping",
  clothes: "clothing",
  home: "residence",
  housing: "housing",
  "rural-life": "rural-life",
  urbanisation: "urbanization",
  population: "population",
  "developing-world": "developing_work",
  traffic: "traffic",
  transport: "transportation",
  law: "law",
  courts: "court",
  crime: "crime",
  government: "government",
  "personal-life": "personal_life",
  lifestyle: "lifestyle",
  "modern-world": "modern_world",
  industrialisation: "industrialization",
  sports: "sport",
  "food-industry": "food_industry",
  space: "space",
  universe: "universe",
};

/** Resolve the illustrated icon for a topic. */
export function topicIcon(topic: string) {
  return `/assets/icons/${ICON_FILES[topic] ?? ICON_FILES.general}.svg`;
}

const PALETTE: Array<[string, string]> = [
  ["#7c5cfc", "from-violet-500 to-indigo-500"],
  ["#0ea5e9", "from-sky-400 to-blue-500"],
  ["#22c55e", "from-green-400 to-emerald-500"],
  ["#f97316", "from-orange-400 to-amber-500"],
  ["#ec4899", "from-pink-400 to-rose-500"],
  ["#14b8a6", "from-teal-400 to-cyan-500"],
  ["#8b5cf6", "from-violet-500 to-purple-600"],
  ["#3b82f6", "from-blue-400 to-indigo-500"],
  ["#84cc16", "from-lime-400 to-green-500"],
  ["#d946ef", "from-fuchsia-400 to-pink-500"],
  ["#64748b", "from-slate-500 to-gray-600"],
  ["#eab308", "from-yellow-400 to-amber-500"],
];

/** key | image asset | vi | en | zh | desc vi | desc en | desc zh */
const ROWS: ReadonlyArray<readonly [string, string, string, string, string, string, string, string]> = [
  ["general", "daily-life", "Tổng hợp", "General", "综合", "Từ vựng đa chủ đề thông dụng", "Everyday words across many topics", "跨主题的日常词汇"],
  ["daily", "daily-life", "Đời sống", "Daily life", "日常生活", "Sinh hoạt thường ngày và thói quen", "Routines, habits and home life", "日常起居与习惯"],
  ["people", "human", "Con người", "People", "人物", "Tính cách, ngoại hình và hành vi", "Personality, appearance and behaviour", "性格、外貌与行为"],
  ["family", "family", "Gia đình", "Family", "家庭", "Quan hệ gia đình và nuôi dạy con", "Family bonds and parenting", "家庭关系与育儿"],
  ["food", "vegestables", "Ẩm thực", "Food", "美食", "Món ăn, khẩu vị và nấu nướng", "Dishes, flavours and cooking", "菜肴、风味与烹饪"],
  ["travel", "travel1", "Du lịch", "Travel", "旅行", "Hành trình, điểm đến và trải nghiệm", "Journeys, destinations and trips", "旅程、目的地与体验"],
  ["work", "job2", "Công việc", "Work", "工作", "Công việc, nhiệm vụ và kỹ năng nghề", "Tasks, duties and job skills", "任务、职责与职业技能"],
  ["workplace", "workplace", "Nơi làm việc", "Workplace", "职场", "Văn phòng, đồng nghiệp và quản lý", "Offices, colleagues and management", "办公室、同事与管理"],
  ["jobs", "employment", "Việc làm & nghề nghiệp", "Jobs & careers", "就业与职业", "Tuyển dụng, nghề nghiệp và thăng tiến", "Hiring, careers and promotion", "招聘、职业与晋升"],
  ["employment", "job", "Việc làm", "Employment", "雇佣", "Hợp đồng lao động và phúc lợi", "Contracts, wages and benefits", "合同、工资与福利"],
  ["business", "business1", "Kinh doanh", "Business", "商业", "Công ty, thương vụ và khởi nghiệp", "Companies, deals and start-ups", "公司、交易与创业"],
  ["economy", "business2", "Kinh tế", "Economy", "经济", "Tài chính, thị trường và tăng trưởng", "Finance, markets and growth", "金融、市场与增长"],
  ["technology", "technology1", "Công nghệ", "Technology", "科技", "Thiết bị số, mạng và đổi mới", "Devices, networks and innovation", "设备、网络与创新"],
  ["science", "technology2", "Khoa học", "Science", "科学", "Nghiên cứu, thí nghiệm và phát hiện", "Research, experiments and discovery", "研究、实验与发现"],
  ["education", "education1", "Giáo dục", "Education", "教育", "Học tập, trường lớp và phương pháp", "Learning, schools and methods", "学习、学校与方法"],
  ["academic", "education2", "Học thuật", "Academic", "学术", "Từ vựng dùng trong nghiên cứu, luận văn", "Vocabulary for research and essays", "研究与论文用词"],
  ["university", "university1", "Đại học", "University", "大学", "Tuyển sinh, học phí và giảng đường", "Admission, tuition and lectures", "招生、学费与课堂"],
  ["student-life", "student-life1", "Đời sống sinh viên", "Student life", "学生生活", "Ký túc xá, câu lạc bộ và bạn bè", "Dorms, clubs and friendship", "宿舍、社团与朋友"],
  ["exams", "examination", "Thi cử", "Exams", "考试", "Ôn tập, giám thị và kết quả", "Revision, invigilation and results", "复习、监考与成绩"],
  ["health", "health2", "Sức khỏe", "Health", "健康", "Khám bệnh, điều trị và phòng bệnh", "Check-ups, treatment and prevention", "就诊、治疗与预防"],
  ["staying-healthy", "kepping-fit1", "Giữ sức khỏe", "Staying healthy", "保持健康", "Miễn dịch, thói quen và chăm sóc bản thân", "Immunity, habits and self-care", "免疫、习惯与自我照护"],
  ["unhealthy-habits", "fast-food", "Thói quen không lành mạnh", "Unhealthy habits", "不良习惯", "Nghiện, ăn uống kém và lối sống ít vận động", "Addiction, poor diet and inactivity", "成瘾、不良饮食与久坐"],
  ["nutrition", "vegestables", "Dinh dưỡng", "Nutrition", "营养", "Chất dinh dưỡng, khẩu phần và chế độ ăn", "Nutrients, portions and diets", "营养、份量与饮食"],
  ["fitness", "kepping-fit2", "Thể hình", "Fitness", "健身", "Tập luyện, sức bền và chấn thương", "Training, endurance and injuries", "训练、耐力与伤病"],
  ["mental-health", "feeling", "Sức khỏe tinh thần", "Mental health", "心理健康", "Căng thẳng, trị liệu và cân bằng cảm xúc", "Stress, therapy and emotional balance", "压力、治疗与情绪平衡"],
  ["diseases", "diseases", "Bệnh tật", "Diseases", "疾病", "Triệu chứng, lây nhiễm và điều trị", "Symptoms, infection and treatment", "症状、传染与治疗"],
  ["hygiene", "health1", "Vệ sinh", "Hygiene", "卫生", "Sạch sẽ, khử trùng và an toàn", "Cleanliness, disinfection and safety", "清洁、消毒与安全"],
  ["emotions", "feeling", "Cảm xúc", "Emotions", "情感", "Vui buồn, lo lắng và đồng cảm", "Joy, worry and empathy", "喜怒哀乐与共情"],
  ["body", "human", "Cơ thể", "Body", "身体", "Bộ phận cơ thể và chức năng", "Body parts and their functions", "身体部位与功能"],
  ["nature", "nature1", "Thiên nhiên", "Nature", "自然", "Cảnh quan, thời tiết và hệ sinh thái", "Landscapes, weather and ecosystems", "景观、天气与生态"],
  ["environment", "nature3", "Môi trường", "Environment", "环境", "Bảo tồn, ô nhiễm và khí hậu", "Conservation, pollution and climate", "保护、污染与气候"],
  ["pollution", "air-pollution", "Ô nhiễm", "Pollution", "污染", "Không khí, nước và chất thải độc hại", "Air, water and toxic waste", "空气、水与有毒废物"],
  ["climate-change", "climates", "Biến đổi khí hậu", "Climate change", "气候变化", "Khí thải, nóng lên và thích ứng", "Emissions, warming and adaptation", "排放、变暖与适应"],
  ["natural-disasters", "natural-disasters", "Thiên tai", "Natural disasters", "自然灾害", "Động đất, lũ lụt và sơ tán", "Earthquakes, floods and evacuation", "地震、洪水与疏散"],
  ["wildlife", "wildlife", "Động vật hoang dã", "Wildlife", "野生动物", "Loài nguy cấp, săn mồi và bảo tồn", "Endangered species and conservation", "濒危物种与保护"],
  ["animals", "animal1", "Động vật", "Animals", "动物", "Vật nuôi, tập tính và môi trường sống", "Pets, behaviour and habitats", "宠物、习性栖地"],
  ["plants", "animal2", "Thực vật", "Plants", "植物", "Cây cối, hoa lá và sinh trưởng", "Trees, flowers and growth", "树木、花草与生长"],
  ["green-revolution", "the-green-revolution", "Cách mạng xanh", "Green revolution", "绿色革命", "Nông nghiệp, thủy lợi và năng suất", "Farming, irrigation and crop yield", "农业、灌溉与产量"],
  ["human-impact", "human-impact", "Tác động của con người", "Human impact", "人类影响", "Khai thác, dấu chân sinh thái", "Exploitation and ecological footprint", "开采与生态足迹"],
  ["society", "society1", "Xã hội", "Society", "社会", "Cộng đồng, bất bình đẳng và xu hướng", "Communities, inequality and trends", "社区、不平等与趋势"],
  ["culture", "society2", "Văn hóa", "Culture", "文化", "Truyền thống, lễ hội và bản sắc", "Traditions, festivals and identity", "传统、节日与认同"],
  ["art", "the-arts", "Nghệ thuật", "Art", "艺术", "Sáng tác, biểu diễn và thẩm mỹ", "Creation, performance and aesthetics", "创作、表演与审美"],
  ["the-arts", "the-arts", "Mỹ thuật & biểu diễn", "The arts", "艺术门类", "Hội họa, âm nhạc và sân khấu", "Painting, music and theatre", "绘画、音乐与戏剧"],
  ["design", "design", "Thiết kế", "Design", "设计", "Nguyên mẫu, chữ nghệ thuật và thẩm mỹ", "Prototypes, typography and style", "原型、字体与风格"],
  ["architecture", "architecture1", "Kiến trúc", "Architecture", "建筑", "Công trình, mặt tiền và quy hoạch", "Buildings, facades and planning", "建筑、立面与规划"],
  ["construction", "construction", "Xây dựng", "Construction", "建筑施工", "Vật liệu, giàn giáo và cải tạo", "Materials, scaffolding and renovation", "材料、脚手架与翻新"],
  ["museums", "museums", "Bảo tàng", "Museums", "博物馆", "Cổ vật, trưng bày và trùng tu", "Artefacts, exhibits and restoration", "文物、展览与修复"],
  ["history", "ancient-times-1", "Lịch sử", "History", "历史", "Triều đại, khảo cổ và sự kiện", "Dynasties, archaeology and events", "朝代、考古与事件"],
  ["time", "time-periods", "Thời gian", "Time", "时间", "Thời kỳ, tần suất và mốc thời gian", "Periods, frequency and deadlines", "时期、频率与期限"],
  ["communication", "communication1", "Giao tiếp", "Communication", "沟通", "Hội thoại, thuyết phục và lắng nghe", "Conversation, persuasion and listening", "对话、说服与倾听"],
  ["language", "language", "Ngôn ngữ", "Language", "语言", "Thành ngữ, phương ngữ và từ nguyên", "Idioms, dialects and etymology", "习语、方言与词源"],
  ["media", "the-media", "Truyền thông", "Media", "传媒", "Tin tức, quảng cáo và dư luận", "News, advertising and public opinion", "新闻、广告与舆论"],
  ["press", "the-press", "Báo chí", "The press", "新闻界", "Tòa soạn, tiêu đề và tự do báo chí", "Newsrooms, headlines and free press", "编辑部、标题与新闻自由"],
  ["marketing", "marketing", "Tiếp thị", "Marketing", "营销", "Thương hiệu, chiến dịch và khách hàng", "Brands, campaigns and customers", "品牌、活动与客户"],
  ["celebrities", "celebrities", "Người nổi tiếng", "Celebrities", "名人", "Danh vọng, truyền thông và từ thiện", "Fame, publicity and philanthropy", "名声、媒体与慈善"],
  ["shopping", "shopping1", "Mua sắm", "Shopping", "购物", "Giá cả, khuyến mãi và tiêu dùng", "Prices, deals and consumer habits", "价格、促销与消费"],
  ["clothes", "shopping2", "Quần áo", "Clothes", "服装", "Trang phục, phong cách và chất liệu", "Garments, style and fabric", "服装、风格与面料"],
  ["home", "house1", "Nhà cửa", "Home", "家居", "Đồ đạc, tiện nghi và sinh hoạt", "Furniture, amenities and living", "家具、设施与起居"],
  ["housing", "house2", "Nhà ở", "Housing", "住房", "Thuê nhà, thế chấp và giá nhà", "Renting, mortgages and prices", "租房、房贷与房价"],
  ["rural-life", "rural-area", "Cuộc sống nông thôn", "Rural life", "乡村生活", "Làng quê, mùa vụ và cộng đồng", "Villages, harvests and community", "乡村、农季与社区"],
  ["urbanisation", "urbanisation", "Đô thị hóa", "Urbanisation", "城市化", "Mở rộng đô thị và hạ tầng", "City growth and infrastructure", "城市扩张与基础设施"],
  ["population", "world-population", "Dân số", "Population", "人口", "Di cư, tuổi thọ và mật độ", "Migration, life expectancy and density", "迁移、寿命与密度"],
  ["developing-world", "the-developing-world", "Thế giới đang phát triển", "The developing world", "发展中国家", "Viện trợ, sinh kế và thiếu thốn", "Aid, livelihoods and deprivation", "援助、生计与贫困"],
  ["traffic", "trafic1", "Ùn tắc giao thông", "Traffic", "交通拥堵", "Kẹt xe, phí ùn tắc và làn đường", "Congestion, charges and cycle lanes", "拥堵、收费与车道"],
  ["transport", "trafic2", "Giao thông vận tải", "Transport", "交通运输", "Phương tiện, tuyến đường và đi lại", "Vehicles, routes and commuting", "车辆、路线与通勤"],
  ["law", "law-system", "Pháp luật", "Law", "法律", "Luật lệ, hợp đồng và trách nhiệm", "Statutes, contracts and liability", "法规、合同与责任"],
  ["courts", "the-courts", "Tòa án", "The courts", "法院", "Xét xử, bồi thẩm và phán quyết", "Trials, juries and verdicts", "审判、陪审与判决"],
  ["crime", "criminals", "Tội phạm", "Crime", "犯罪", "Trộm cắp, lừa đảo và giám sát", "Theft, fraud and surveillance", "盗窃、诈骗与监控"],
  ["government", "law-system", "Chính phủ", "Government", "政府", "Chính sách, bầu cử và ngoại giao", "Policy, elections and diplomacy", "政策、选举与外交"],
  ["personal-life", "personal-life", "Đời sống cá nhân", "Personal life", "个人生活", "Mục tiêu, thói quen và cân bằng", "Goals, habits and balance", "目标、习惯与平衡"],
  ["lifestyle", "life-style1", "Lối sống", "Lifestyle", "生活方式", "Thư giãn, tối giản và tiêu dùng", "Leisure, minimalism and consumption", "休闲、极简与消费"],
  ["modern-world", "modern-world", "Thế giới hiện đại", "Modern world", "现代世界", "Toàn cầu hóa và nghịch lý thời đại", "Globalisation and modern paradoxes", "全球化与时代悖论"],
  ["industrialisation", "industrialisation", "Công nghiệp hóa", "Industrialisation", "工业化", "Nhà máy, sản xuất và chuyển đổi", "Factories, production and transition", "工厂、生产与转型"],
  ["sports", "sport1", "Thể thao", "Sports", "体育", "Thi đấu, huấn luyện và thành tích", "Competition, coaching and records", "比赛、训练与成绩"],
  ["food-industry", "industry-food", "Công nghiệp thực phẩm", "Food industry", "食品工业", "Chế biến, đóng gói và an toàn thực phẩm", "Processing, packaging and food safety", "加工、包装与食品安全"],
  ["space", "outer-space", "Không gian vũ trụ", "Space", "太空", "Thám hiểm, vệ tinh và phi hành gia", "Exploration, satellites and astronauts", "探索、卫星与宇航员"],
  ["universe", "universe1", "Vũ trụ", "Universe", "宇宙", "Hành tinh, thiên hà và vật lý thiên văn", "Planets, galaxies and astrophysics", "行星、星系与天体物理"],
];

const TOPIC_LIST: TopicInfo[] = ROWS.map((row, index) => {
  const [key, imageKey, vi, en, zh, descVi, descEn, descZh] = row;
  const [color, gradient] = PALETTE[index % PALETTE.length];
  return {
    key,
    vi,
    en,
    zh,
    descVi,
    descEn,
    descZh,
    color,
    gradient,
    image: topicImage(imageKey),
    icon: topicIcon(key),
  };
});

export const TOPICS: Record<string, TopicInfo> = Object.fromEntries(
  TOPIC_LIST.map((topic) => [topic.key, topic])
);

export const TOPIC_KEYS = TOPIC_LIST.map((topic) => topic.key);

export type Topic = string;

export function topicInfo(topic: string): TopicInfo {
  return TOPICS[topic] ?? TOPICS.general;
}

export function topicName(topic: string, language: Language) {
  const info = topicInfo(topic);
  return language === "en" ? info.en : language === "zh" ? info.zh : info.vi;
}

export function topicDescription(topic: string, language: Language) {
  const info = topicInfo(topic);
  return language === "en" ? info.descEn : language === "zh" ? info.descZh : info.descVi;
}

/**
 * Recommended learning progression on the New Words page:
 * everyday words first, then practical communication, professional life,
 * academic vocabulary, industry terminology and finally rarer expressions.
 * The catch-all `general` topic is left out on purpose — every stage below
 * holds narrow, single-subject topics.
 */
export const LEARNING_PATH_STAGES: Array<{ title: { vi: string; en: string; zh: string }; keys: string[] }> = [
  {
    title: { vi: "Từ vựng thường ngày", en: "Everyday words", zh: "日常词汇" },
    keys: [
      "daily",
      "people",
      "family",
      "food",
      "home",
      "clothes",
      "shopping",
      "health",
      "body",
      "emotions",
      "time",
      "sports",
      "personal-life",
      "lifestyle",
    ],
  },
  {
    title: { vi: "Giao tiếp & ứng dụng", en: "Communication & practical use", zh: "沟通与实用表达" },
    keys: [
      "communication",
      "language",
      "travel",
      "transport",
      "traffic",
      "housing",
      "rural-life",
      "staying-healthy",
      "unhealthy-habits",
      "nutrition",
      "fitness",
      "mental-health",
      "hygiene",
      "diseases",
    ],
  },
  {
    title: { vi: "Công việc & học tập", en: "Work, study & professional life", zh: "工作、学习与职场" },
    keys: [
      "work",
      "workplace",
      "jobs",
      "employment",
      "business",
      "economy",
      "marketing",
      "education",
      "university",
      "student-life",
      "exams",
      "technology",
    ],
  },
  {
    title: { vi: "Từ vựng học thuật", en: "Academic vocabulary", zh: "学术词汇" },
    keys: ["academic", "science", "society", "culture", "history", "government", "law"],
  },
  {
    title: { vi: "Chuyên ngành & kỹ thuật", en: "Specialised & industry terms", zh: "专业与行业术语" },
    keys: [
      "art",
      "the-arts",
      "design",
      "architecture",
      "construction",
      "museums",
      "media",
      "press",
      "celebrities",
      "urbanisation",
      "population",
      "developing-world",
      "industrialisation",
      "food-industry",
    ],
  },
  {
    title: { vi: "Nâng cao & ít gặp", en: "Advanced & less common", zh: "进阶与生僻表达" },
    keys: [
      "nature",
      "environment",
      "pollution",
      "climate-change",
      "natural-disasters",
      "wildlife",
      "animals",
      "plants",
      "green-revolution",
      "human-impact",
      "crime",
      "courts",
      "modern-world",
      "space",
      "universe",
    ],
  },
];

/** Flat, ordered list of the topics recommended to new learners. */
export const LEARNING_PATH: string[] = LEARNING_PATH_STAGES.flatMap((stage) => stage.keys);

export function stageTitle(title: { vi: string; en: string; zh: string }, language: Language) {
  return language === "en" ? title.en : language === "zh" ? title.zh : title.vi;
}

/**
 * Topic groups used by the Explore Topics page.
 *
 * Each topic belongs to exactly one group — the one that fits it best — so the
 * page never repeats the same card under two headings. When a new topic is
 * added to `ROWS`, add it here too; `npm run lint` will not catch a missing
 * entry, so keep the list exhaustive.
 */
export const TOPIC_GROUPS: Array<{ title: { vi: string; en: string; zh: string }; keys: string[] }> = [
  {
    title: { vi: "Đời sống hằng ngày", en: "Everyday life", zh: "日常生活" },
    keys: [
      "general",
      "daily",
      "personal-life",
      "lifestyle",
      "family",
      "people",
      "emotions",
      "home",
      "housing",
      "shopping",
      "clothes",
      "food",
      "time",
    ],
  },
  {
    title: { vi: "Sức khỏe & cơ thể", en: "Health & body", zh: "健康与身体" },
    keys: [
      "health",
      "staying-healthy",
      "unhealthy-habits",
      "nutrition",
      "fitness",
      "mental-health",
      "diseases",
      "hygiene",
      "body",
      "sports",
    ],
  },
  {
    title: { vi: "Học tập & ngôn ngữ", en: "Learning & language", zh: "学习与语言" },
    keys: ["education", "academic", "university", "student-life", "exams", "language", "communication"],
  },
  {
    title: { vi: "Công việc & kinh doanh", en: "Work & business", zh: "工作与商业" },
    keys: ["work", "workplace", "jobs", "employment", "business", "economy", "marketing", "food-industry"],
  },
  {
    title: { vi: "Công nghệ & khoa học", en: "Technology & science", zh: "科技与科学" },
    keys: ["technology", "science", "industrialisation", "space", "universe"],
  },
  {
    title: { vi: "Xã hội & pháp luật", en: "Society & law", zh: "社会与法律" },
    keys: ["society", "government", "law", "courts", "crime", "population", "developing-world", "modern-world"],
  },
  {
    title: { vi: "Môi trường & thiên nhiên", en: "Environment & nature", zh: "环境与自然" },
    keys: [
      "environment",
      "pollution",
      "climate-change",
      "natural-disasters",
      "wildlife",
      "animals",
      "plants",
      "nature",
      "green-revolution",
      "human-impact",
    ],
  },
  {
    title: { vi: "Văn hóa & nghệ thuật", en: "Culture & arts", zh: "文化与艺术" },
    keys: [
      "culture",
      "art",
      "the-arts",
      "design",
      "architecture",
      "construction",
      "museums",
      "history",
      "media",
      "press",
      "celebrities",
    ],
  },
  {
    title: { vi: "Du lịch & địa điểm", en: "Travel & places", zh: "旅行与地域" },
    keys: ["travel", "transport", "traffic", "urbanisation", "rural-life"],
  },
];


export const LEVELS: Record<
  Level,
  { label: string; vi: string; en: string; zh: string; color: string; bg: string; gradient: string }
> = {
  A1: { label: "A1", vi: "Sơ cấp", en: "Beginner", zh: "入门", color: "text-emerald-700", bg: "bg-emerald-100", gradient: "from-emerald-400 to-green-500" },
  A2: { label: "A2", vi: "Căn bản", en: "Elementary", zh: "基础", color: "text-teal-700", bg: "bg-teal-100", gradient: "from-teal-400 to-cyan-500" },
  B1: { label: "B1", vi: "Trung cấp", en: "Intermediate", zh: "中级", color: "text-sky-700", bg: "bg-sky-100", gradient: "from-sky-400 to-blue-500" },
  B2: { label: "B2", vi: "Trên trung cấp", en: "Upper-intermediate", zh: "中高级", color: "text-indigo-700", bg: "bg-indigo-100", gradient: "from-indigo-400 to-violet-500" },
  C1: { label: "C1", vi: "Nâng cao", en: "Advanced", zh: "高级", color: "text-orange-700", bg: "bg-orange-100", gradient: "from-orange-400 to-amber-500" },
  C2: { label: "C2", vi: "Thành thạo", en: "Proficient", zh: "精通", color: "text-rose-700", bg: "bg-rose-100", gradient: "from-rose-400 to-red-500" },
};

export const LEVEL_ORDER: Level[] = ["A1", "A2", "B1", "B2", "C1", "C2"];
